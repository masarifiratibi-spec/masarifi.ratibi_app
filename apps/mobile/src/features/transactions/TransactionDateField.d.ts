export interface TransactionDateFieldProps {
  value: number;
  disabled?: boolean;
  label?: string;
  maximumDate?: Date;
  timeZone?: string;
  onChange: (value: number) => void;
}

export function TransactionDateField(
  props: TransactionDateFieldProps
): JSX.Element;
