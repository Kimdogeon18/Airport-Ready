import { useState } from 'react'

export default function FlightLayoutPicker({ flightLayouts, onSelect, disabled = false }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  if (!flightLayouts) return null

  const { basis, layout, publishedLayouts } = flightLayouts
  if (publishedLayouts.length < 2 || basis === 'registration' || basis === 'aircraft') return null
  const selectedId = basis === 'selected' ? layout.id : ''

  async function select(id) {
    setPending(true)
    setError('')
    try {
      await onSelect(publishedLayouts.find((candidate) => candidate.id === id)?.layout ?? null)
    } catch (failure) {
      setError(failure.message)
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="seat-layout-picker">
      <label>
        예약 화면에서 확인한 좌석 배치
        <select value={selectedId} disabled={pending || disabled} onChange={(event) => select(event.target.value)}>
          <option value="">모르겠어요</option>
          {publishedLayouts.map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.title}</option>)}
        </select>
      </label>
      {error && <p className="field-help" role="alert">{error}</p>}
    </div>
  )
}
