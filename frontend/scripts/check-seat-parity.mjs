// Run with Node 22+, a read-only local app URL, its SQLite path and a Playwright installation.
// node scripts/check-seat-parity.mjs <url> <database> <playwright module> [browser executable]
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createRequire } from 'node:module'

const [url, database, playwright, executablePath] = process.argv.slice(2)
const db = new DatabaseSync(database, { readOnly: true })
const browser = await createRequire(import.meta.url)(playwright).chromium.launch({ executablePath })
const page = await browser.newPage()
page.setDefaultTimeout(8000)
const errors = []
page.on('pageerror', error => errors.push(error.message))
async function api(path) {
  const response = await fetch(url + path)
  assert.equal(response.status, 200)
  return response.json()
}
async function openFlight(flight, date) {
  await page.evaluate(({flight,date}) => {
    sessionStorage.setItem('airport-ready-trip', JSON.stringify({
      flightSearch:{flights:[flight], departure_date:date}, selectedFlightIndex:0,
    }))
  }, {flight,date})
  await page.reload()
}
try {
  const catalog = await api('/api/seat-layouts')
  const layouts = db.prepare('SELECT * FROM seat_layouts ORDER BY layout_id').all()
  assert.deepEqual(catalog.map(l=>l.layout_id).sort(), layouts.map(l=>l.layout_id).sort())
  await page.goto(url + '/#seats')
  const totals = {seats:0, facilities:0, accessible:0, bassinet:0, pet:0, lavatories:0}
  for (const l of layouts) {
    const data = await api('/api/seat-layouts/' + l.layout_id)
    const rows = JSON.parse(l.cabin_rows)
    const facilities = JSON.parse(l.facilities) || []
    assert.deepEqual(data.rows,rows)
    assert.deepEqual(data.facilities, facilities.map(({type,after_row,before_row,side,deck})=>({type,after_row,before_row,side,deck})))
    const seats = db.prepare('SELECT * FROM seats WHERE layout_id=?').all(l.layout_id)
    assert.equal(data.seats && Object.keys(data.seats).length,seats.length)
    const markers = {}
    for (const seat of seats) {
      const traits = JSON.parse(seat.traits), restrictions = JSON.parse(seat.restrictions)
      assert.deepEqual(data.seats[seat.seat_number], {zone:seat.zone, traits, restrictions})
      markers[seat.seat_number] = [!!restrictions?.disabled_designated,!!traits.bassinet,!!restrictions?.pet_designated]
      for (const [i,k] of ['accessible','bassinet','pet'].entries()) totals[k]+=Number(markers[seat.seat_number][i])
    }
    await openFlight({flight_number:l.airline_code+'1',source:'saved',seat_layout:l},'2026-01-01')
    await page.locator('.cabin-seat[data-seat]').first().waitFor()
    const actual = await page.locator('.cabin-fuselage').evaluateAll(decks => decks.flatMap(deck=>{
      const floor = Number(deck.getAttribute('aria-label').match(/\d+/)[0])
      return [...deck.querySelectorAll('.cabin-row')].map(row=>({
        deck:floor,row:Number(row.querySelector('.cabin-row-number').textContent),
        groups:[...row.querySelectorAll('.cabin-seat-group')].map(g=>[...g.children].map(s=>s.dataset.seat?.slice(-1) || '.').join('')),
        cabin_class:row.querySelector('.cabin-seat').dataset.cabin,
      }))
    }))
    assert.deepEqual(actual,rows.toSorted((a,b)=>a.deck-b.deck || a.row-b.row))
    const buttons = page.locator('button[data-seat]')
    const labels = await buttons.evaluateAll(nodes=>nodes.map(n=>[n.dataset.seat,n.getAttribute('aria-label')]))
    assert.deepEqual(labels.map(([id])=>id).sort(),Object.keys(markers).sort())
    for(const [id,label] of labels) assert.deepEqual(['장애인 지정 좌석','요람 앞 좌석','반려동물 지정 좌석'].map(m=>label.includes(m)),markers[id])
    const placed = await page.locator('[data-facility]').evaluateAll(nodes=>nodes.map(n=>{
      const container=n.closest('.cabin-facilities'), next=container.nextElementSibling
      let prev=container.previousElementSibling
      while(prev && !prev.matches('.cabin-row')) prev=prev.previousElementSibling
      let following=next
      while(following && !following.matches('.cabin-row')) following=following.nextElementSibling
      return [n.dataset.facility,Number(n.closest('.cabin-fuselage').getAttribute('aria-label').match(/\d+/)[0]),
        'LCR'[[...container.children].indexOf(n.parentElement)],prev && Number(prev.firstChild.textContent),following && Number(following.firstChild.textContent)]
    }))
    const expected = facilities.map(f=>{
      const deckRows=actual.filter(r=>r.deck===f.deck).map(r=>r.row)
      const i=f.after_row!=null ? deckRows.indexOf(f.after_row)+1 : deckRows.indexOf(f.before_row)
      return [f.type,f.deck,f.side,deckRows[i-1]??null,deckRows[i]??null]
    })
    assert.deepEqual(placed.map(JSON.stringify).sort(),expected.map(JSON.stringify).sort())
    const id=labels.find(([id])=>markers[id].some(Boolean))?.[0] || labels[0][0]
    await page.locator('[data-seat="'+id+'"]').click()
    assert.equal(await page.locator('.cabin-seat-detail-heading strong').textContent(),id)
    await page.getByRole('button',{name:'추천 조합 보기'}).click()
    await page.locator('[data-recommended]').first().waitFor()
    totals.seats+=seats.length; totals.facilities+=placed.length
    totals.lavatories+=facilities.filter(f=>f.type.startsWith('lavatory')).length
  }
  console.log(layouts.length,'layouts',totals)
  for(const trip of db.prepare('SELECT flight_number,flight_date,aircraft_type,aircraft_registration,layout_id FROM trips').all()){
    const layout=layouts.find(l=>l.layout_id===trip.layout_id)
    await openFlight({...trip, source:'saved',seat_layout:layout},trip.flight_date)
    await page.locator('.seat-flight').waitFor()
    const options=await page.locator('.seat-guide select').first().locator('option').allTextContents()
    console.log(trip.flight_number,trip.aircraft_type,options)
    if (!trip.layout_id && trip.aircraft_type==='B739') assert.deepEqual(options.slice(1).sort(),layouts.filter(l=>l.airline_code===trip.flight_number.slice(0,2)&&['B737-900','B737-900ER'].includes(l.aircraft_type)).map(l=>l.display_name).sort())
  }
  assert.deepEqual(errors,[])
} finally { await browser.close(); db.close() }
