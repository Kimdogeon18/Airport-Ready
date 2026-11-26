import { useId, useRef } from 'react'
import './ClearableInput.css'

export default function ClearableInput({ label, value, onClear, ...inputProps }) {
  const id = useId()
  const input = useRef(null)

  return (
    <div className="clearable-field">
      <label htmlFor={id}>{label}</label>
      <div className="clearable-input">
        <input type="text" {...inputProps} id={id} ref={input} value={value} />
        {value && (
          <button
            type="button"
            aria-label={label + ' 지우기'}
            disabled={inputProps.disabled}
            onClick={() => {
              onClear()
              input.current.focus()
            }}
          >
            <span aria-hidden="true">×</span>
          </button>
        )}
      </div>
    </div>
  )
}
