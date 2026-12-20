'use client'

import FooterLink from "@/components/form/FooterLink"
import InputField from "@/components/form/InputField"
import { signIn } from "next-auth/react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

const SignIn = () => {
  const router = useRouter();
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await signIn('credentials', {
      redirect: false,
      email: (e.target as HTMLFormElement).email.value,
      password: (e.target as HTMLFormElement).password.value,
    })

    if (res?.error) {
      // "CredentialsSignin" = wrong email/password; anything else is a message
      // thrown by authorize(), e.g. the backend's rate-limit notice.
      toast.error(res.error === "CredentialsSignin" ? "Invalid email or password" : res.error)
    } else {
      router.push("/dashboard");
    }
  };

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
      <p className="text-sm text-ink-muted mt-1 mb-8">Sign in to see your finances.</p>

      <form className="w-full flex flex-col gap-4" onSubmit={handleSubmit}>
        <InputField 
          name="email"
          label="Email"
          placeholder="Enter your email address"
          value=""
        />
        
        <InputField 
          name="password"
          label="Password"
          placeholder="Enter your password"
          value=""
          type="password"
        />

        <button type="submit" className="h-11 rounded-lg bg-action hover:bg-action-hover text-on-action text-sm font-medium transition-colors cursor-pointer disabled:cursor-wait disabled:opacity-70">Sign In</button>

        <FooterLink text="Don't have an account?" linkText="Sign Up" href="/sign-up" />
      </form>
    </>
  )
}

export default SignIn