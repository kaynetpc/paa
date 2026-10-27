import { ConfirmInline } from "../../ui/ConfirmInline";

type ConfirmActionProps = {
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  busy?: boolean;
  danger?: boolean;
};

export function ConfirmAction(props: ConfirmActionProps) {
  return <ConfirmInline {...props} />;
}
