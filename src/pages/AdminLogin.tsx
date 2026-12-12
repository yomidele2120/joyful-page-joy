import { BrandLogo } from '@/components/BrandLogo';
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { Shield } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useCaptcha } from '@/components/auth/Captcha';
import { supabase } from '@/integrations/supabase/client';

export default function AdminLogin() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const { signIn, isAdmin, user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const captcha = useCaptcha();

  // If already admin, redirect
  useEffect(() => {
    if (!authLoading && user && isAdmin) {
      navigate('/admin');
    }
  }, [authLoading, user, isAdmin, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { error, roles } = await signIn(email, password, captcha.token, captcha.provider === 'recaptcha');
      if (error) throw error;

      const isUserAdmin = roles?.includes('admin');
      if (!isUserAdmin) {
        await supabase.auth.signOut();
        throw new Error('This account does not have admin access.');
      }

      toast.success('Welcome, Admin!');
      navigate('/admin', { replace: true });
    } catch (err: any) {
      toast.error(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
      if (captcha.required) captcha.reset();
    }
  };

  return (
    <div className="min-h-screen bg-foreground flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-card p-8 rounded-lg shadow-2xl">
        <div className="flex flex-col items-center justify-center gap-4 mb-6">
          <BrandLogo className="h-10" />
          <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center">
            <Shield className="w-6 h-6 text-destructive" />
          </div>
        </div>
        <h1 className="font-heading text-xl font-bold text-center mb-1">Admin Access</h1>
        <p className="text-sm text-muted-foreground text-center mb-6">IT Hub Africa Control Panel</p>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor="email">Admin Email</Label>
            <Input id="email" type="email" value={email} onChange={e => setEmail(e.target.value)} required />
          </div>
          <div>
            <Label htmlFor="password">Password</Label>
            <Input id="password" type="password" value={password} onChange={e => setPassword(e.target.value)} required />
          </div>
          {captcha.widget}
          <Button type="submit" variant="destructive" className="w-full font-heading font-semibold" disabled={loading || !captcha.ready}>
            {loading ? 'Verifying...' : 'Access Admin Panel'}
          </Button>
        </form>
      </div>
    </div>
  );
}
