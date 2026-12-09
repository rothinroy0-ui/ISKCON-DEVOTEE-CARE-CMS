import React, { useState } from 'react';
import { Phone, Lock, Eye, EyeOff, Loader2, Sparkles, ShieldCheck, AlertCircle } from 'lucide-react';
import { apiRequest, setToken } from '../api';
import { playWelcomeAudio } from '../utils/welcomeAudio';

export default function Login({ onLogin }) {
  const [mobile, setMobile] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    const digits = String(mobile || '').replace(/\D/g, '').slice(-10);
    if (digits.length !== 10) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (!password) {
      setError('Please enter your password.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const data = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ mobile: digits, password }),
      });
      setToken(data.token);
      playWelcomeAudio(data.user?.name);
      onLogin(data.user);
    } catch (err) {
      setError(err.message || 'Invalid mobile number or password');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden px-4 py-6 sm:px-6"
      style={{
        background:
          'radial-gradient(circle at 12% 15%, rgba(251, 146, 60, 0.22), transparent 44%), radial-gradient(circle at 88% 85%, rgba(21, 128, 61, 0.16), transparent 46%), linear-gradient(155deg, #FFFDF7 0%, #FDF6E9 52%, #F3FAF4 100%)',
        paddingTop: 'max(1.5rem, env(safe-area-inset-top))',
        paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom))',
      }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-24 h-72 w-72 rounded-full bg-orange-300/20 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -bottom-24 h-80 w-80 rounded-full bg-emerald-300/20 blur-3xl"
      />

      <div className="relative z-10 w-full max-w-md overflow-hidden rounded-3xl border border-amber-200/80 bg-[#FFFDF9]/95 shadow-2xl shadow-orange-900/10 backdrop-blur-md">
        <div className="h-2 w-full bg-gradient-to-r from-orange-500 via-amber-500 to-emerald-600" />

        <div className="px-6 pt-8 pb-7 sm:px-8 sm:pt-9 sm:pb-8">
          <div className="flex flex-col items-center text-center">
            <div className="relative mb-4 flex h-20 w-20 items-center justify-center rounded-2xl border border-amber-200/90 bg-gradient-to-br from-amber-50 to-orange-50 p-2 shadow-sm">
              <img
                src="/logo.png"
                alt="ISKCON Devotee Care Logo"
                className="h-full w-full rounded-xl object-contain"
              />
            </div>

            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50/90 px-3 py-1 text-[11px] font-bold tracking-wide text-emerald-800 uppercase">
              <Sparkles className="h-3 w-3 text-orange-600" />
              ISKCON Durgapur · Radhapur
            </span>

            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-slate-900 sm:text-[26px]">
              ISKCON Devotee Care
            </h1>
            <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-slate-600">
              Hare Krishna! Sign in with your registered mobile number and password.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-left text-xs leading-relaxed font-semibold text-rose-800 shadow-xs"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <span>{error}</span>
              </div>
            )}

            <div>
              <label
                htmlFor="login-mobile"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Mobile Number
              </label>
              <div className="relative">
                <Phone className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-saffron-600" />
                <input
                  id="login-mobile"
                  required
                  type="tel"
                  inputMode="numeric"
                  autoComplete="username"
                  placeholder="Enter 10-digit mobile number"
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  className="min-h-[46px] w-full rounded-xl border border-amber-200 bg-white py-2.5 pr-4 pl-10 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="mb-1.5 block text-xs font-semibold text-slate-700"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-saffron-600" />
                <input
                  id="login-password"
                  required
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="min-h-[46px] w-full rounded-xl border border-amber-200 bg-white py-2.5 pr-11 pl-10 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:bg-amber-50 hover:text-slate-600"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="flex min-h-[48px] w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-orange-600 to-amber-600 px-5 py-3 text-sm font-bold text-white shadow-md shadow-orange-600/25 transition hover:from-orange-700 hover:to-amber-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Signing in...</span>
                </>
              ) : (
                <span>Sign In</span>
              )}
            </button>
          </form>

          <div className="mt-6 rounded-2xl border border-emerald-200/70 bg-gradient-to-br from-emerald-50/70 to-amber-50/50 p-3.5">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-emerald-700/10 text-emerald-700">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div className="text-left text-xs leading-relaxed text-slate-600">
                <p className="font-bold text-emerald-900">
                  Authorized Sevaks Only
                </p>
                <p className="mt-0.5 text-[11px] text-slate-600">
                  Sign in with the mobile number and password registered by your temple administrator.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <p className="relative z-10 mt-5 text-center text-[11px] font-medium text-slate-500">
        ISKCON Durgapur · Radhapur Devotee Care Portal
      </p>
    </div>
  );
}
