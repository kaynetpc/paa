import { useId, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";

type Shared = {
  label: string;
  hideLabel?: boolean;
  hint?: string;
  error?: string;
  id?: string;
  shellClassName?: string;
};

type FieldProps = Shared &
  (
    | ({ multiline?: false } & InputHTMLAttributes<HTMLInputElement>)
    | ({ multiline: true } & TextareaHTMLAttributes<HTMLTextAreaElement>)
  );

export const controlClass = "paa-field";

export function Field(props: FieldProps) {
  const generated = useId();
  const id = props.id ?? generated;
  const hintId = props.hint ? `${id}-hint` : undefined;
  const errorId = props.error ? `${id}-error` : undefined;
  const described = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  const label = (
    <span className={props.hideLabel ? "paa-sr" : undefined}>{props.label}</span>
  );
  return (
    <label className={`flex flex-col gap-1 text-sm ${props.shellClassName ?? ""}`.trim()} htmlFor={id}>
      {label}
      {props.multiline ? (
        <Area id={id} described={described} invalid={Boolean(props.error)} props={props} />
      ) : (
        <Control id={id} described={described} invalid={Boolean(props.error)} props={props} />
      )}
      {props.hint && (
        <span id={hintId} className="paa-meta">
          {props.hint}
        </span>
      )}
      {props.error && (
        <span id={errorId} className="text-xs text-red-700">
          {props.error}
        </span>
      )}
    </label>
  );
}

function controlProps(props: FieldProps): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...props };
  for (const key of ["label", "hideLabel", "hint", "error", "multiline", "id", "className", "shellClassName"]) {
    delete copy[key];
  }
  return copy;
}

function Control({
  id,
  described,
  invalid,
  props,
}: {
  id: string;
  described?: string;
  invalid: boolean;
  props: FieldProps;
}) {
  return (
    <input
      {...(controlProps(props) as InputHTMLAttributes<HTMLInputElement>)}
      id={id}
      className={`${controlClass} ${invalid ? "paa-field-invalid" : ""} ${props.className ?? ""}`.trim()}
      aria-invalid={invalid || undefined}
      aria-describedby={described}
    />
  );
}

function Area({
  id,
  described,
  invalid,
  props,
}: {
  id: string;
  described?: string;
  invalid: boolean;
  props: FieldProps;
}) {
  return (
    <textarea
      {...(controlProps(props) as TextareaHTMLAttributes<HTMLTextAreaElement>)}
      id={id}
      className={`${controlClass} ${invalid ? "paa-field-invalid" : ""} ${props.className ?? ""}`.trim()}
      aria-invalid={invalid || undefined}
      aria-describedby={described}
    />
  );
}

export function FieldHint({ children }: { children: ReactNode }) {
  return <span className="paa-meta">{children}</span>;
}
