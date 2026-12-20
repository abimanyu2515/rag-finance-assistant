const InputField = ({ name, label, value, placeholder, type="text", disabled }: FormInputProps) => {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-sm font-medium" htmlFor={name}> {label} </label>

      <input 
        className="h-11 w-full px-3 bg-control border border-line text-ink text-base sm:text-sm placeholder:text-ink-subtle rounded-lg outline-none focus:border-brand focus:ring-2 focus:ring-brand/30 transition-colors"
        id={name}
        name={name}
        type={type}
        defaultValue={value}
        placeholder={placeholder}
        disabled={disabled}
      />
    </div>
  )
}

export default InputField