import Link from "next/link"

const FooterLink = ({ text, linkText, href }: FooterLinkProps) => {
  return (
    <div className="text-center pt-2 text-sm text-ink-muted">
      <p>
        {text} {` `}
        <Link className="font-medium text-ink underline underline-offset-4" href={href}>
          {linkText}
        </Link>
      </p>
    </div>
  )
}

export default FooterLink