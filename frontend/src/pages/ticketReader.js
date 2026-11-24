import { createWorker, PSM } from 'tesseract.js'
import ocrWorker from 'tesseract.js/dist/worker.min.js?url'
import ocrCore from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url'
import englishModel from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url'
import koreanModel from '@tesseract.js-data/kor/4.0.0_best_int/kor.traineddata.gz?url'
import { flightNumberKey } from '../flightApi.js'

const months = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ')
export const MAX_TICKET_BYTES = 15 * 1024 * 1024
const MAX_PAGES = 5

function unique(values) {
  const matches = new Set(values.filter(Boolean))
  return matches.size === 1 ? matches.values().next().value : ''
}

function uniqueFlight(numbers) {
  const byFlight = new Map()
  for (const number of numbers) {
    const key = flightNumberKey(number)
    if (!byFlight.has(key)) byFlight.set(key, number)
  }
  return unique([...byFlight.values()])
}

function flightsIn(values, labeled = false) {
  const numberPattern = labeled ? '[0-9O]{1,8}' : '[0-9O]{1,4}'
  const flightPattern = new RegExp(
    String.raw`\b([A-Z]{2}|[A-Z]\d|\d[A-Z])[ \t-]*(${numberPattern})([A-Z]?)\b`, 'g',
  )
  return values.flatMap((value) => [...value.matchAll(flightPattern)].flatMap(([, carrier, digits, suffix]) => {
    if (!/\d/.test(digits)) return []
    // OCR sometimes inserts an extra leading zero after a flight-number label.
    const number = digits.replaceAll('O', '0').replace(/^0+(?=\d{4}$)/, '')
    return number.length <= 4 ? [carrier + number + suffix] : []
  }))
}

function isoDate(year, month, day) {
  const value = [year, String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-')
  const date = new Date(value + 'T00:00:00Z')
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : ''
}

function datesIn(text) {
  const numeric = [...text.matchAll(/\b(20\d{2})\s*(?:[-./]\s*|년\s*)(\d{1,2})\s*(?:[-./]\s*|월\s*)(\d{1,2})\b/g)]
    .map(([, year, month, day]) => isoDate(year, month, day))
  const named = [...text.matchAll(/\b(\d{1,2})[\s./-]*(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[\s,./-]*(20\d{2})\b/g)]
    .map(([, day, month, year]) => isoDate(year, months.indexOf(month) + 1, day))
  return [...numeric, ...named].filter(Boolean)
}

function labeledValues(lines, label) {
  return lines.flatMap((line, index) => {
    const match = line.match(label)
    if (!match) return []
    const value = line.slice(match.index + match[0].length)
    return [value.replace(/^[\s:#-]+/, '') || lines[index + 1] || '']
  })
}

function seatIn(lines) {
  const label = /(?:좌석(?:[ \t]*번호)?|\bSEAT\b(?:[ \t]+(?:NO\b\.?|NUMBER\b))?)[ \t:#-]*(?:\n[ \t]*)?([0-9]{1,3})[ \t]*([A-Z])\b/gu
  return unique([...lines.join('\n').matchAll(label)].flatMap(([, row, letter]) =>
    Number(row) > 0 ? [Number(row) + letter] : [],
  ))
}

export function ticketDetails(text) {
  const lines = text.normalize('NFKC').toUpperCase().split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const flightLabel = /항공편명|편명|\bFLIGHT\b(?!\s+(?:DURATION|TIME|DATE|STATUS|CLASS)\b)(?:\s*(?:NO\.?|NUMBER))?/u
  const departureLabel = /출발일(?:자|시)?|출발|\bDEPARTURE\b|\bDEPART\b/u
  const otherDate = /발행|발권|예약일|도착|\bISSU(?:E|ED)\b|\bBOOKING DATE\b|\bARRIV(?:AL|E)\b/u
  const itineraryStart = lines.findIndex(line => /여정(?:정보)?|\b[IT]TINERARY\s*$/u.test(line))
  const itinerary = itineraryStart < 0 ? [] : lines.slice(itineraryStart + 1)
  const itineraryEnd = itinerary.findIndex(line => /유의사항|\bNOTICE\b/u.test(line))
  const itineraryLines = itineraryEnd < 0 ? itinerary : itinerary.slice(0, itineraryEnd)
  const labeledFlights = flightsIn(labeledValues(itineraryStart < 0 ? lines : itineraryLines, flightLabel), true)
  const itineraryFlights = flightsIn(itineraryLines.filter(line =>
    !/예약번호|항공권번호|기종|유효기간|\b(?:BOOKING REFERENCE|TICKET NUMBER|AIRCRAFT TYPE|FARE BASIS|BAGGAGE|SEAT NUMBER|VALIDITY|FLIGHT DURATION|SKYPASS)\b/u.test(line),
  ))
  const candidates = itineraryStart < 0 ? flightsIn(lines) : itineraryFlights
  const labeledDates = labeledValues(lines, departureLabel).flatMap(line => datesIn(line.split(otherDate)[0]))
  return {
    number: uniqueFlight(labeledFlights.length ? labeledFlights : candidates),
    date: unique(labeledDates.length ? labeledDates : lines.filter(line => !otherDate.test(line)).flatMap(datesIn)),
    seat: seatIn(lines),
  }
}

export async function readTicket(file) {
  let worker
  async function recognize(image) {
    if (!worker) {
      const absolute = (url) => new URL(url, window.location.href).href
      const models = {
        'eng.traineddata.gz': absolute(englishModel),
        'kor.traineddata.gz': absolute(koreanModel),
      }
      // Tesseract expects both model filenames under one directory. Vite hashes each asset.
      const bootstrap = URL.createObjectURL(new Blob([
        'const models = ' + JSON.stringify(models) + ';',
        'const fetchAsset = self.fetch.bind(self);',
        'self.fetch = (url, options) => fetchAsset(models[String(url).split("/").pop()] || url, options);',
        'importScripts(' + JSON.stringify(absolute(ocrWorker)) + ');',
      ], { type: 'text/javascript' }))
      try {
        worker = await createWorker('eng', 1, {
          workerPath: bootstrap,
          corePath: absolute(ocrCore),
          langPath: window.location.origin,
          workerBlobURL: false,
          errorHandler: () => {},
        })
      } finally {
        URL.revokeObjectURL(bootstrap)
      }
    }
    await worker.reinitialize('eng')
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO })
    const { data } = await worker.recognize(image)
    const details = ticketDetails(data.text)
    if (details.number && details.date && details.seat) return data.text

    // Sparse mode can recover a flight code in a separate itinerary column.
    let combined = data.text
    if (!details.number || !details.date) {
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT })
      const sparse = await worker.recognize(image)
      combined += '\n' + sparse.data.text
      const combinedDetails = ticketDetails(combined)
      if (combinedDetails.number && combinedDetails.date && combinedDetails.seat) return combined
    }

    await worker.reinitialize('eng+kor')
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO })
    const korean = await worker.recognize(image)
    return combined + '\n' + korean.data.text
  }

  try {
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      return ticketDetails(await recognize(file))
    }

    const [pdfjs, { default: pdfWorker }] = await Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ])
    pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker
    const documentTask = pdfjs.getDocument({ data: await file.arrayBuffer(), isEvalSupported: false })
    try {
      const pdf = await documentTask.promise
      const text = []
      for (let pageNumber = 1; pageNumber <= Math.min(pdf.numPages, MAX_PAGES); pageNumber += 1) {
        const page = await pdf.getPage(pageNumber)
        const content = await page.getTextContent()
        const pageText = content.items.map(item => (item.str ?? '') + (item.hasEOL ? '\n' : ' ')).join('')
        text.push(pageText)
        if (pageText.trim()) continue

        const size = page.getViewport({ scale: 1 })
        const viewport = page.getViewport({ scale: Math.min(2.5, 2200 / Math.max(size.width, size.height)) })
        const canvas = document.createElement('canvas')
        canvas.width = Math.ceil(viewport.width)
        canvas.height = Math.ceil(viewport.height)
        try {
          await page.render({ canvas, viewport }).promise
          text.push(await recognize(canvas))
        } finally {
          canvas.width = canvas.height = 0
        }
      }
      return { ...ticketDetails(text.join('\n')), pageLimitReached: pdf.numPages > MAX_PAGES }
    } finally {
      await documentTask.destroy()
    }
  } finally {
    await worker?.terminate()
  }
}
