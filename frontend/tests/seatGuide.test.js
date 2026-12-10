import test from 'node:test'
import assert from 'node:assert/strict'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

test('seat guide without a selected flight renders its recovery link', async (t) => {
  const server = await createServer({ server: { middlewareMode: true }, appType: 'custom' })
  t.after(() => server.close())
  const { default: SeatGuide } = await server.ssrLoadModule('/src/pages/SeatGuide.jsx')

  for (const search of [null, { flights: [] }]) {
    const html = renderToStaticMarkup(createElement(SeatGuide, { search }))
    assert.match(html, /이용할 항공편을 먼저 선택하세요/)
    assert.match(html, /href="#flight"/)
  }

  const html = renderToStaticMarkup(createElement(SeatGuide, {
    search: { flights: [{ flight_number: 'KE2043' }] },
  }))
  assert.match(html, /항공편 선택하기/)
  assert.match(html, /href="#result"/)
})
