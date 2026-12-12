import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { useCaptcha } from '@/components/auth/Captcha';
import { signUpWithRecaptcha } from '@/lib/gatedSignup';
import { trackRegistration } from '@/lib/tracking';
import SupplierTermsBox, { type CurrentTerms } from '@/components/suppliers/SupplierTermsBox';
import { BANKS, BANK_PLACEHOLDER, isValidAccountNumber } from '@/lib/banks';
import { useBankAccountName, lookupMessage } from '@/hooks/useBankAccountName';
import { Upload, User, Mail, Store, MapPin, Tags, Gift, Hash, BadgeCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { SelectField, PhoneField, ChoiceGroup, CheckboxRow, LegalText, COUNTRIES } from '@/components/auth/AuthShell';
import { applyStoredReferral, readReferralCode, storeReferralCode } from '@/lib/referral';
import { SellerSignupShell, IconField, IconPasswordField, BigButton, BackButton } from '@/components/auth/SellerSignupKit';

const BUSINESS_TYPES: Record<string, string> = {
  starter: 'Starter business',
  registered: 'Registered business',
};

interface Form {
  country: string; businessName: string; firstName: string; lastName: string; email: string;
  phone: string; whatsappNumber: string; password: string; confirmPassword: string; businessType: string; marketing: boolean;
  companyAddress: string; productCategories: string; storeDescription: string;
  bankName: string; bankAccountNumber: string; bankAccountName: string; referralCode: string;
}

const STEP_TITLES = ['Create your account', 'Tell buyers about your business', 'Where should we pay you?'];
const STEP_HINTS = ['Who is opening the shop?', 'This is what buyers see on your shop page.', 'Required. Your payment account is set up automatically from these details once an admin approves you.'];

export default function SupplierSignup() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const captcha = useCaptcha();
  const [step, setStep] = useState(1);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [terms, setTerms] = useState<CurrentTerms | null>(null);
  const [form, setForm] = useState<Form>({
    country: 'Nigeria', businessName: '', firstName: '', lastName: '', email: '',
    phone: '', whatsappNumber: '', password: '', confirmPassword: '', businessType: '', marketing: false,
    companyAddress: '', productCategories: '', storeDescription: '',
    bankName: '', bankAccountNumber: '', bankAccountName: '',
    referralCode: readReferralCode() ?? '',
  });
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [docFile, setDocFile] = useState<File | null>(null);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm(p => ({ ...p, [key]: value }));

  const step1Ready =
    !!form.firstName.trim() && !!form.lastName.trim() && !!form.email.trim() &&
    !!form.phone && !!form.whatsappNumber && form.password.length >= 8 && form.password === form.confirmPassword;
  const step2Ready = !!form.businessName.trim() && !!form.businessType && !!form.companyAddress.trim();
  const lookup = useBankAccountName(form.bankName, form.bankAccountNumber);
  useEffect(() => {
    // Paystack's name replaces anything typed. If the check is unavailable, the supplier types it instead.
    if (lookup.state === 'verified') setForm(f => (f.bankAccountName === lookup.name ? f : { ...f, bankAccountName: lookup.name }));
    else if (lookup.state !== 'unavailable') setForm(f => (f.bankAccountName ? { ...f, bankAccountName: '' } : f));
  }, [lookup]);
  const bankReady =
    !!form.bankName && form.bankName !== BANK_PLACEHOLDER &&
    isValidAccountNumber(form.bankAccountNumber) && !!form.bankAccountName.trim();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step < 3) return;
    if (!termsAccepted || !terms) { toast.error('Please read and accept the Supplier Terms and Commission Policy to register.'); return; }
    if (!bankReady) { toast.error('Please choose your bank and enter your 10-digit account number and account name'); return; }
    if (logoFile && logoFile.size > 10 * 1024 * 1024) { toast.error('The logo must be smaller than 10MB'); return; }
    if (docFile && docFile.size > 10 * 1024 * 1024) { toast.error('The verification document must be smaller than 10MB'); return; }
    setLoading(true);
    try {
      const fullName = `${form.firstName.trim()} ${form.lastName.trim()}`;

      // 1. Create the auth user (email confirmation must be OFF in Supabase so
      //    the new user is signed in straight away).
      let newUser: { id: string } | null = null;
      if (captcha.provider === 'recaptcha') {
        // Google reCAPTCHA is checked by the server (secure-auth) before the account is created.
        const r = await signUpWithRecaptcha({
          email: form.email.trim(), password: form.password, fullName,
          metadata: { country: form.country, marketing_opt_in: form.marketing }, captchaToken: captcha.token,
        });
        if (r.error) throw r.error;
        newUser = (await supabase.auth.getUser()).data.user;
      } else {
        const { data: signUpData, error: authError } = await supabase.auth.signUp({
          email: form.email.trim(),
          password: form.password,
          options: { data: { full_name: fullName, country: form.country, marketing_opt_in: form.marketing }, ...(captcha.token ? { captchaToken: captcha.token } : {}) },
        });
        if (authError) throw authError;
        newUser = signUpData.user;
        if (newUser && !signUpData.session) {
          throw new Error('Account created, but email confirmation is still on. Turn it off in Supabase > Authentication > Providers > Email.');
        }
      }
      if (!newUser) throw new Error('Signup failed');

      const userId = newUser.id;

      // 2. Upload logo
      let logoUrl = null;
      if (logoFile) {
        const ext = logoFile.name.split('.').pop();
        const path = `${userId}/logo.${ext}`;
        const { error: uploadErr } = await supabase.storage.from('vendor-assets').upload(path, logoFile);
        if (!uploadErr) {
          const { data: urlData } = supabase.storage.from('vendor-assets').getPublicUrl(path);
          logoUrl = urlData.publicUrl;
        }
      }

      // 3. Upload verification doc to the PRIVATE bucket (only you and the admin can open it)
      let docPath: string | null = null;
      if (docFile) {
        const ext = docFile.name.split('.').pop();
        const path = `${userId}/verification.${ext}`;
        const { error: uploadErr } = await supabase.storage.from('vendor-docs').upload(path, docFile);
        if (!uploadErr) docPath = path;
      }

      // 4. Create the supplier account on the server. register_supplier() refuses to run unless
      //    the agreement is accepted, and it records the acceptance, the terms version and the date.
      const categories = form.productCategories.split(',').map(c => c.trim()).filter(Boolean);
      const { data: newVendorId, error: vendorError } = await (supabase as any).rpc('register_supplier', {
        _payload: {
          store_name: form.businessName.trim(),
          store_description: form.storeDescription || null,
          phone: form.phone,
          whatsapp_number: form.whatsappNumber,
          company_name: form.businessName.trim(),
          address: form.companyAddress,
          logo_url: logoUrl,
          business_type: BUSINESS_TYPES[form.businessType],
          product_categories: categories,
        },
        _terms_version: terms.version,
        _accepted: termsAccepted,
      });
      if (vendorError) throw vendorError;
      const vendorRow = { id: newVendorId as string };

      // 4a. Referral code (optional). A refusal never blocks signup; a code that could not be applied yet is retried at first sign-in.
      const typedCode = form.referralCode.trim();
      if (typedCode) {
        storeReferralCode(typedCode);
        await applyStoredReferral('code_signup', typedCode.toUpperCase());
      }

      // 4b. Bank details and the verification document live in a private table
      if (form.bankName || form.bankAccountNumber || form.bankAccountName || docPath) {
        const { error: privateError } = await supabase.from('vendor_private').insert({
          vendor_id: vendorRow.id,
          user_id: userId,
          bank_name: form.bankName || null,
          bank_account_number: form.bankAccountNumber || null,
          bank_account_name: form.bankAccountName || null,
          verification_document_path: docPath,
        });
        if (privateError) console.error('Private vendor details:', privateError);
      }

      // (The vendor role is now granted by register_supplier(), together with the agreement.)

      trackRegistration('supplier');
      toast.success('Supplier account created! You can now sign in.');
      navigate('/suppliers-login');
    } catch (err: any) {
      toast.error(err.message || 'Signup failed');
    } finally {
      setLoading(false);
      if (captcha.required) captcha.reset();
    }
  };

  return (
    <SellerSignupShell step={step}>
      <h2 className="font-heading text-2xl font-bold text-slate-900">{STEP_TITLES[step - 1]}</h2>
      <p className="mb-6 mt-1 text-sm text-slate-500">{STEP_HINTS[step - 1]}</p>

      <form onSubmit={handleSubmit}>
        {step === 1 && (
          <>
            <SelectField label="Country" value={form.country} onChange={v => set('country', v)} options={COUNTRIES} />
            <div className="grid gap-x-4 sm:grid-cols-2">
              <IconField label="First name" icon={User} value={form.firstName} onChange={e => set('firstName', e.target.value)} autoComplete="given-name" required />
              <IconField label="Last name" icon={User} value={form.lastName} onChange={e => set('lastName', e.target.value)} autoComplete="family-name" required />
            </div>
            <IconField label="Email address" type="email" icon={Mail} value={form.email} onChange={e => set('email', e.target.value)} autoComplete="email" required />
            <PhoneField value={form.phone} onChange={v => set('phone', v)} required />
            <PhoneField label="WhatsApp number" value={form.whatsappNumber} onChange={v => set('whatsappNumber', v)} required />
            <IconPasswordField label="Password" showMeter value={form.password} onChange={e => set('password', e.target.value)} autoComplete="new-password" minLength={8} required />
            <IconPasswordField label="Confirm password" value={form.confirmPassword} onChange={e => set('confirmPassword', e.target.value)} autoComplete="new-password" required />
            {form.confirmPassword && form.password !== form.confirmPassword && (
              <p className="-mt-2 mb-4 text-sm text-red-600" role="alert">The two passwords don’t match.</p>
            )}
            <CheckboxRow checked={form.marketing} onChange={v => set('marketing', v)}>
              I consent to IT Hub Africa sending me marketing emails (seller tips, new features, etc.)
            </CheckboxRow>
            <BigButton type="button" disabled={!step1Ready} onClick={() => setStep(2)}>Next: Store Details →</BigButton>
            <LegalText />
          </>
        )}

        {step === 2 && (
          <>
            <IconField label="Business name" icon={Store} value={form.businessName} onChange={e => set('businessName', e.target.value)} autoComplete="organization" required />
            <ChoiceGroup
              legend="What type of business do you own?"
              name="businessType"
              value={form.businessType}
              onChange={v => set('businessType', v)}
              options={[
                { value: 'starter', label: 'Starter business', hint: 'I’m testing my ideas with real customers, and preparing to register my company' },
                { value: 'registered', label: 'Registered business', hint: 'My business has the approval, documentation, and licences required to operate legally' },
              ]}
            />
            <IconField label="Business address" icon={MapPin} value={form.companyAddress} onChange={e => set('companyAddress', e.target.value)} autoComplete="street-address" required />
            <IconField label="Product categories (optional)" icon={Tags} value={form.productCategories} onChange={e => set('productCategories', e.target.value)} placeholder="Fashion, Electronics, Home & Kitchen" />
            <div className="mb-4">
              <label htmlFor="storeDescription" className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">Store description (optional)</label>
              <textarea
                id="storeDescription"
                rows={3}
                value={form.storeDescription}
                onChange={e => set('storeDescription', e.target.value)}
                placeholder="Tell buyers what you sell and where you ship from"
                className="block w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[15px] text-slate-800 placeholder:text-slate-400 outline-none focus:border-accent focus:ring-2 focus:ring-accent/25"
              />
            </div>
            <UploadRow label="Business logo (optional)" cta="Choose a logo" file={logoFile} accept="image/*" onFile={setLogoFile} />
            <UploadRow label="Verification document (optional)" cta="Choose a document" file={docFile} accept=".pdf,.jpg,.jpeg,.png" onFile={setDocFile} />
            <IconField label="Referral code (optional)" icon={Gift} value={form.referralCode} onChange={e => set('referralCode', e.target.value.toUpperCase())} placeholder="Who invited you?" autoComplete="off" />
            <div className="flex gap-3">
              <BackButton onClick={() => setStep(1)} />
              <BigButton type="button" disabled={!step2Ready} onClick={() => setStep(3)}>Next: Payout & Submit →</BigButton>
            </div>
          </>
        )}

        {step === 3 && (
          <>
            <SelectField label="Bank name" value={form.bankName || BANK_PLACEHOLDER} onChange={v => set('bankName', v === BANK_PLACEHOLDER ? '' : v)} options={[BANK_PLACEHOLDER, ...BANKS]} />
            <IconField label="Account number (10 digits)" icon={Hash} inputMode="numeric" maxLength={10} value={form.bankAccountNumber} onChange={e => set('bankAccountNumber', e.target.value.replace(/\D/g, ''))} />
            <IconField label="Account name" icon={BadgeCheck} value={form.bankAccountName} readOnly={lookup.state !== 'unavailable'}
              placeholder={lookup.state === 'unavailable' ? '' : 'Shows here after you enter your account number'}
              onChange={e => set('bankAccountName', e.target.value)} />
            {lookup.state === 'verified'
              ? <p className="-mt-2 mb-4 text-sm font-medium text-emerald-700" role="status">Verified by Paystack. Is this your account?</p>
              : lookupMessage(lookup) && <p className={`-mt-2 mb-4 text-sm ${lookup.state === 'not_found' || lookup.state === 'bank_unsupported' ? 'text-red-600' : 'text-slate-500'}`} role="status">{lookupMessage(lookup)}</p>}
            <SupplierTermsBox onChange={(a, t) => { setTermsAccepted(a); setTerms(t); }} />
            {captcha.widget}
            <div className="flex gap-3">
              <BackButton onClick={() => setStep(2)} />
              <BigButton type="submit" loading={loading} disabled={!bankReady || !captcha.ready || !termsAccepted}>Create my account</BigButton>
            </div>
          </>
        )}
      </form>

      <p className="mt-6 border-t border-slate-200 pt-5 text-center text-[15px] text-slate-600">
        Already have a supplier account?{' '}
        <Link to="/suppliers-login" className="font-semibold text-primary hover:underline">Sign in</Link>
      </p>
    </SellerSignupShell>
  );
}

function UploadRow({
  label, cta, file, accept, onFile,
}: { label: string; cta: string; file: File | null; accept: string; onFile: (f: File | null) => void }) {
  return (
    <div className="mb-4">
      <span className="mb-1.5 block text-xs font-bold uppercase tracking-wide text-slate-500">{label}</span>
      <label className="flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 text-[15px] text-slate-600 hover:bg-slate-50 focus-within:ring-2 focus-within:ring-primary/30">
        <Upload className="h-4 w-4 shrink-0" />
        <span className="truncate">{file ? file.name : cta}</span>
        <input type="file" accept={accept} className="sr-only" onChange={e => onFile(e.target.files?.[0] || null)} />
      </label>
    </div>
  );
}
