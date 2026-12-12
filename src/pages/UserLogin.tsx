import { useState, useEffect, useRef } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { useCaptcha } from '@/components/auth/Captcha';
import GoogleButton from '@/components/auth/GoogleButton';
import { toast } from 'sonner';
import { trackRegistration } from '@/lib/tracking';
import { signInBlock, takeGoogleIntent, setGoogleIntent, authBusy } from '@/lib/loginIntent';
import { supabase } from '@/integrations/supabase/client';
import {
  AuthShell, AuthFooterLink, Field, PasswordField, SelectField, PhoneField, ChoiceGroup,
  CheckboxRow, SubmitButton, LegalText, COUNTRIES,
} from '@/components/auth/AuthShell';

// Buyer sign in + create account (one page, switched with ?mode=signup).
export default function UserLogin() {
  const [params, setParams] = useSearchParams();
  const isLogin = params.get('mode') !== 'signup';
  const setMode = (mode: 'login' | 'signup') => {
    setParams(mode === 'signup' ? { mode } : {}, { replace: true });
  };

  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({
    country: 'Nigeria', businessName: '', firstName: '', lastName: '', email: '', phone: '', password: '',
    buyerType: '', resells: '', marketing: false,
  });
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm(f => ({ ...f, [key]: value }));

  const { signIn, signUp, user, isAdmin, isVendor, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const captcha = useCaptcha();

  // Redirect already-logged-in users to the right dashboard.
  const submitting = useRef(false);
  useEffect(() => {
    if (!authLoading && user) {
      if (submitting.current || authBusy()) return; // the form decides where to go after its own sign-in
      // Came back from "Continue with Google" on this buyers' page: suppliers are turned away.
      if (takeGoogleIntent() === 'buyer' && isVendor && !isAdmin) {
        supabase.auth.signOut().finally(() => toast.error(signInBlock('buyer', ['vendor'])!));
        return;
      }
      if (isAdmin) navigate('/admin', { replace: true });
      else if (isVendor) navigate('/supplier-dashboard', { replace: true });
      else navigate('/user-dashboard', { replace: true });
    }
  }, [authLoading, user, isAdmin, isVendor, navigate]);

  const canSignUp =
    !!form.firstName.trim() && !!form.lastName.trim() && !!form.email.trim() && !!form.phone &&
    form.password.length >= 8 && !!form.buyerType && !!form.resells;
  const canSignIn = !!form.email.trim() && form.password.length >= 6;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    submitting.current = true;
    try {
      if (isLogin) {
        const { error, roles } = await signIn(form.email.trim(), form.password, captcha.token, captcha.provider === 'recaptcha');
        if (error) throw error;
        const blocked = signInBlock('buyer', roles);
        if (blocked) {
          await supabase.auth.signOut();
          throw new Error(blocked);
        }
        toast.success('Welcome back!');
        navigate(roles.includes('admin') ? '/admin' : '/user-dashboard', { replace: true });
      } else {
        const fullName = `${form.firstName.trim()} ${form.lastName.trim()}`;
        const { error } = await signUp(form.email.trim(), form.password, fullName, {
          country: form.country,
          phone: form.phone,
          business_name: form.businessName.trim(),
          buyer_type: form.buyerType,
          buys_to_resell: form.resells === 'yes',
          marketing_opt_in: form.marketing,
        }, captcha.token, captcha.provider === 'recaptcha');
        if (error) throw error;
        // The new account is already signed in (the redirect effect above takes over).
        trackRegistration('buyer');
        toast.success('Account created successfully!');
        navigate('/user-dashboard', { replace: true });
      }
    } catch (err: any) {
      toast.error(err.message || 'Authentication failed');
    } finally {
      submitting.current = false;
      setLoading(false);
      if (captcha.required) captcha.reset();
    }
  };

  return (
    <AuthShell
      title={isLogin ? 'Sign in to your account' : 'Create your account'}
      subtitle={isLogin ? 'Welcome back. Enter your details to continue.' : 'It takes about a minute.'}
      footer={
        isLogin
          ? <>Don’t have an account?{' '}<button type="button" onClick={() => setMode('signup')} className="font-semibold text-primary underline-offset-4 hover:underline">Sign up</button></>
          : <>Already have an account?{' '}<button type="button" onClick={() => setMode('login')} className="font-semibold text-primary underline-offset-4 hover:underline">Sign in</button></>
      }
    >
      <GoogleButton key={isLogin ? "in" : "up"} audience="buyer" text={isLogin ? 'signin_with' : 'signup_with'} onStart={() => setGoogleIntent('buyer')} label={isLogin ? 'Sign in with Google' : 'Sign up with Google'} />
      <form onSubmit={handleSubmit} noValidate={false}>
        {!isLogin && (
          <>
            <SelectField label="Country" value={form.country} onChange={v => set('country', v)} options={COUNTRIES} />
            <Field label="Business name (optional)" value={form.businessName} onChange={e => set('businessName', e.target.value)} autoComplete="organization" />
            <Field label="First name" value={form.firstName} onChange={e => set('firstName', e.target.value)} autoComplete="given-name" required />
            <Field label="Last name" value={form.lastName} onChange={e => set('lastName', e.target.value)} autoComplete="family-name" required />
          </>
        )}

        <Field label="Email address" type="email" value={form.email} onChange={e => set('email', e.target.value)} autoComplete="email" required />

        {!isLogin && <PhoneField value={form.phone} onChange={v => set('phone', v)} required />}

        <PasswordField
          value={form.password}
          onChange={e => set('password', e.target.value)}
          autoComplete={isLogin ? 'current-password' : 'new-password'}
          minLength={isLogin ? 6 : 8}
          required
        />
        {isLogin && (
          <p className="-mt-2 mb-3 text-right text-sm">
            <Link to="/forgot-password" className="font-semibold text-primary hover:underline">Forgot your password?</Link>
          </p>
        )}

        {!isLogin && (
          <>
            <ChoiceGroup
              legend="What type of buyer are you?"
              name="buyerType"
              value={form.buyerType}
              onChange={v => set('buyerType', v)}
              options={[
                { value: 'individual', label: 'Individual buyer', hint: 'I’m buying for myself, my shop or a small project.' },
                { value: 'registered_business', label: 'Registered business', hint: 'My company buys in bulk and may need invoices and quotations.' },
              ]}
            />
            <ChoiceGroup
              legend="Do you buy to resell?"
              name="resells"
              value={form.resells}
              onChange={v => set('resells', v)}
              inline
              options={[{ value: 'yes', label: 'Yes, I do' }, { value: 'no', label: 'No, I don’t' }]}
            />
            <p className="-mt-2 mb-2 text-sm font-semibold text-slate-600">Email marketing (optional)</p>
            <CheckboxRow checked={form.marketing} onChange={v => set('marketing', v)}>
              I consent to IT Hub Africa sending me marketing emails (special offers, new products, etc.)
            </CheckboxRow>
          </>
        )}

        {captcha.widget}
        <SubmitButton loading={loading} disabled={(isLogin ? !canSignIn : !canSignUp) || !captcha.ready}>
          {isLogin ? 'Sign in' : 'Create my account'}
        </SubmitButton>

        {!isLogin && <LegalText />}
      </form>

      <div className="mt-5 text-center text-[15px] text-slate-600">
        Selling on IT Hub Africa?{' '}
        <Link to={isLogin ? '/suppliers-login' : '/supplier-signup'} className="font-semibold text-primary hover:underline">
          {isLogin ? 'Sign in as a supplier' : 'Create a supplier account'}
        </Link>
      </div>
    </AuthShell>
  );
}
