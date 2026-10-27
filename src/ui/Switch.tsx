import { useId, type MouseEvent } from "react";

type SwitchProps = {
  checked: boolean;
  label: string;
  hint?: string;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
};

export function Switch({ checked, label, hint, disabled = false, onChange }: SwitchProps) {
  const labelId = useId();
  const hintId = useId();

  function toggle(event: MouseEvent) {
    event.preventDefault();
    if (!disabled) {
      onChange(!checked);
    }
  }

  return (
    <div className="paa-switch-row">
      <button
        type="button"
        role="switch"
        className="paa-switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={hint ? hintId : undefined}
        disabled={disabled}
        onClick={toggle}
      />
      <span className="min-w-0 cursor-pointer" onClick={toggle}>
        <span id={labelId} className="block text-sm font-medium leading-5">
          {label}
        </span>
        {hint && (
          <span id={hintId} className="paa-meta mt-0.5 block">
            {hint}
          </span>
        )}
      </span>
    </div>
  );
}
