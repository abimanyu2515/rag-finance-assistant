// Pill submit button for the auth forms: the chevron grows a tail on hover.
const SubmitButton = ({ children, disabled }: { children: React.ReactNode; disabled?: boolean }) => (
  <button
    type="submit"
    disabled={disabled}
    className="group mt-2 inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-action px-5 text-sm font-semibold text-on-action transition-colors hover:bg-action-hover cursor-pointer disabled:cursor-wait disabled:opacity-70"
  >
    {children}
    <svg className="mt-px" width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
      <path className="opacity-0 transition-opacity group-hover:opacity-100 group-disabled:opacity-0" d="M0 5h7" stroke="currentColor" strokeWidth="1.5" fill="none" />
      <path className="transition-transform group-hover:translate-x-[3px] group-disabled:translate-x-0" d="M1 1l4 4-4 4" stroke="currentColor" strokeWidth="1.5" fill="none" />
    </svg>
  </button>
)

export default SubmitButton
