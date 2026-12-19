import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const next = searchParams.get('next') ?? '/clientes'

  if (code) {
    const supabase = await createClient()
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    if (!error) {
      // Records when a new account accepted the terms (Google sign-in cannot pass it up front).
      const { data: { user } } = await supabase.auth.getUser()
      if (user && !user.user_metadata?.terms_accepted_at) {
        await supabase.auth.updateUser({ data: { terms_accepted_at: new Date().toISOString() } })
      }
      return NextResponse.redirect(`${origin}${next}`)
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth_failed`)
}
