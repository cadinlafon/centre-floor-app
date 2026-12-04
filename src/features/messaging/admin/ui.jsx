import { ui } from "./styles";
// Small shared pieces for the admin editors (rich text, buttons, colors,
// popups, notices). The look matches the existing admin forms.

export function Field({ label, hint, children, style }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "5px", ...style }}>
      {label && <label style={ui.fieldLabel}>{label}</label>}
      {children}
      {hint && <span style={ui.hint}>{hint}</span>}
    </div>
  );
}

export function Segmented({ value, options, onChange, ariaLabel }) {
  return (
    <div style={ui.segment} role="group" aria-label={ariaLabel}>
      {options.map(([v, l]) => (
        <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)} style={value === v ? { ...ui.segBtn, ...ui.segOn } : ui.segBtn}>{l}</button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, children }) {
  return (
    <label style={ui.check}>
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} /> {children}
    </label>
  );
}


