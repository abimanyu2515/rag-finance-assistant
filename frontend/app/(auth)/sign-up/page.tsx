'use client'

import FooterLink from "@/components/form/FooterLink"
import InputField from "@/components/form/InputField"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { toast } from "sonner"

const SignUp = () => {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.SubmitEvent) => {
    e.preventDefault();
    setLoading(true);

    try{
      const response = await fetch(`${process.env.NEXT_PUBLIC_BACKEND_URL}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: (e.target as HTMLFormElement).fullname.value,
          email: (e.target as HTMLFormElement).email.value,
          password: (e.target as HTMLFormElement).password.value
        })
      })

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.message || "Failed to sign up")
      }

      toast.success("Account created", { description: "Sign in with your new email and password." })
      router.push('/sign-in')

    } catch (error) {
        console.error("Unable to Sign Up", error)
        toast.error("Couldn’t create your account", {
          description: error instanceof Error ? error.message : undefined,
        })
    } finally {
        setLoading(false)
    }
  };

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
      <p className="text-sm text-ink-muted mt-1 mb-8">Then load demo data or connect a sandbox bank.</p>

      <form className="w-full flex flex-col gap-4" onSubmit={handleSubmit}>
        <InputField 
          name="fullname"
          label="Full Name"
          placeholder="Enter your full name"
          value=""
        />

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

        <button type="submit" disabled={loading} className="h-11 rounded-lg bg-action hover:bg-action-hover text-on-action text-sm font-medium transition-colors cursor-pointer disabled:cursor-wait disabled:opacity-70">{loading ? "Creating account…" : "Sign Up"}</button>

        <FooterLink text="Already have an account?" linkText="Sign In" href="/sign-in" />
      </form>
    </>
  )
}

export default SignUp