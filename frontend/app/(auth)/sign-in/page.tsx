'use client'

import FooterLink from "@/components/form/FooterLink"
import InputField from "@/components/form/InputField"
import SubmitButton from "@/components/form/SubmitButton"
import { signIn } from "next-auth/react"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"

const SignIn = () => {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const res = await signIn('credentials', {
      redirect: false,
      email: (e.target as HTMLFormElement).email.value,
      password: (e.target as HTMLFormElement).password.value,
    })

    if (res?.error) {
      // "CredentialsSignin" = wrong email/password; anything else is a message
      // thrown by authorize(), e.g. the backend's rate-limit notice.
      toast.error(res.error === "CredentialsSignin" ? "Invalid email or password" : res.error)
      setLoading(false)
    } else {
      router.push("/dashboard");
    }
  };

  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">Welcome back</h1>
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

        <SubmitButton disabled={loading}>{loading ? "Signing in…" : "Sign in"}</SubmitButton>

        <FooterLink text="Don't have an account?" linkText="Sign Up" href="/sign-up" />
      </form>
    </>
  )
}

export default SignIn