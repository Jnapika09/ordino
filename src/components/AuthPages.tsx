import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, KeyRound, Mail, RefreshCw } from 'lucide-react';
import { mapAuthErrorMessage, useAuth } from '../contexts/AuthContext';

export type AuthViewMode =
  | 'login'
  | 'register-customer'
  | 'register-business'
  | 'forgot-password'
  | 'reset-password';

interface AuthPagesProps {
  initialMode: AuthViewMode;
  onBackToLanding: () => void;
  onAuthenticated: (intendedMode: AuthViewMode) => void;
}

export function AuthPages({
  initialMode,
  onBackToLanding,
  onAuthenticated,
}: AuthPagesProps) {
  const {
    firebaseUser,
    emailVerified,
    signInWithGoogle,
    loginWithEmail,
    registerWithEmail,
    requestPasswordReset,
    completePasswordReset,
    resendVerification,
    refreshVerification,
    logout,
  } = useAuth();

  const [mode, setMode] = useState<AuthViewMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [oobCode, setOobCode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('oobCode') || '';
  });
  const [newPassword, setNewPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const handleGoogle = async () => {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      await signInWithGoogle();
      onAuthenticated(mode);
    } catch (err) {
      setError(mapAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);

    try {
      if (mode === 'login') {
        await loginWithEmail(email.trim(), password);
        onAuthenticated(mode);
      } else if (mode === 'register-customer' || mode === 'register-business') {
        const res = await registerWithEmail({
          email: email.trim(),
          password,
          displayName: displayName.trim(),
          phone: phone.trim(),
          intendedRole: mode === 'register-business' ? 'admin' : 'customer',
        });
        if (res.needsVerification) {
          setNotice(
            'Account created. A verification link has been sent to your email. Please verify your email or use Google Sign-In.'
          );
        } else {
          onAuthenticated(mode);
        }
      } else if (mode === 'forgot-password') {
        await requestPasswordReset(email.trim());
        setNotice('Password reset instructions sent to your email address.');
      } else if (mode === 'reset-password') {
        if (!oobCode.trim()) {
          throw new Error('Please paste the reset code from your password reset link.');
        }
        await completePasswordReset(oobCode.trim(), newPassword);
        setNotice('Password updated. You can now sign in with your new password.');
        setMode('login');
      }
    } catch (err) {
      setError(mapAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  if (firebaseUser && !emailVerified) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[#E6E0D4] rounded-2xl p-8">
          <Mail className="w-8 h-8 text-[#9E7A31] mb-4" />
          <h1 className="font-display text-2xl font-semibold text-[#1F2421] mb-2">
            Verify your email to continue
          </h1>
          <p className="text-sm text-[#5C635E] leading-relaxed mb-6">
            QueueLess enforces verified accounts for database security. We sent a verification link
            to <span className="font-medium text-[#1F2421]">{firebaseUser.email}</span>.
          </p>

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]">
              {error}
            </div>
          )}
          {notice && (
            <div className="mb-4 p-3 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#166534]">
              {notice}
            </div>
          )}

          <div className="space-y-3">
            <button
              onClick={async () => {
                setLoading(true);
                const ok = await refreshVerification();
                setLoading(false);
                if (ok) {
                  onAuthenticated(mode);
                } else {
                  setError('Email is not verified yet. Please click the link in your inbox.');
                }
              }}
              disabled={loading}
              className="w-full py-2.5 px-4 bg-[#1F2421] text-white text-sm font-medium rounded-lg hover:bg-[#323834] transition-colors flex items-center justify-center gap-2"
            >
              <RefreshCw className="w-4 h-4" />
              <span>I’ve Verified My Email</span>
            </button>

            <button
              onClick={async () => {
                setError(null);
                await resendVerification();
                setNotice('Verification email resent.');
              }}
              className="w-full py-2.5 px-4 bg-white border border-[#E6E0D4] text-[#1F2421] text-sm font-medium rounded-lg hover:border-[#B68F40] transition-colors"
            >
              Resend Verification Email
            </button>

            <button
              onClick={async () => {
                await logout();
                await handleGoogle();
              }}
              className="w-full py-2.5 px-4 bg-[#FAF8F4] border border-[#E6E0D4] text-[#1F2421] text-sm font-medium rounded-lg hover:border-[#B68F40] transition-colors"
            >
              Switch to Instant Google Sign-In
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FAF8F4] flex flex-col justify-center py-12 px-6">
      <div className="max-w-md w-full mx-auto">
        <button
          onClick={onBackToLanding}
          className="inline-flex items-center gap-2 text-sm text-[#5C635E] hover:text-[#1F2421] mb-8"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to QueueLess</span>
        </button>

        <div className="bg-white border border-[#E6E0D4] rounded-2xl p-8">
          <div className="mb-6">
            <p className="font-display text-lg font-bold text-[#1F2421]">QueueLess</p>
            <h1 className="font-display text-2xl font-semibold text-[#1F2421] mt-2">
              {mode === 'login' && 'Sign in to your account'}
              {mode === 'register-customer' && 'Create a customer account'}
              {mode === 'register-business' && 'Register your business'}
              {mode === 'forgot-password' && 'Reset your password'}
              {mode === 'reset-password' && 'Choose a new password'}
            </h1>
            <p className="text-sm text-[#5C635E] mt-1">
              {mode === 'register-business'
                ? 'Set up your clinic, lab, salon, or service centre in minutes.'
                : 'Book appointments, track live queues, and claim waitlist slots.'}
            </p>
          </div>

          {/* Account Type / Mode Tabs */}
          {(mode === 'login' || mode === 'register-customer' || mode === 'register-business') && (
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#F3EFE6] rounded-lg mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  mode === 'login'
                    ? 'bg-white text-[#1F2421]'
                    : 'text-[#5C635E] hover:text-[#1F2421]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register-customer');
                  setError(null);
                }}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  mode === 'register-customer'
                    ? 'bg-white text-[#1F2421]'
                    : 'text-[#5C635E] hover:text-[#1F2421]'
                }`}
              >
                Customer
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register-business');
                  setError(null);
                }}
                className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                  mode === 'register-business'
                    ? 'bg-white text-[#1F2421]'
                    : 'text-[#5C635E] hover:text-[#1F2421]'
                }`}
              >
                Business
              </button>
            </div>
          )}

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] leading-relaxed">
              {error}
            </div>
          )}
          {notice && (
            <div className="mb-4 p-3 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#166534] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{notice}</span>
            </div>
          )}

          {/* Google Sign-In Primary Option */}
          {(mode === 'login' || mode === 'register-customer' || mode === 'register-business') && (
            <>
              <button
                type="button"
                onClick={handleGoogle}
                disabled={loading}
                className="w-full py-2.5 px-4 bg-white border border-[#E6E0D4] hover:border-[#B68F40] text-[#1F2421] text-sm font-medium rounded-lg transition-colors flex items-center justify-center gap-2.5 mb-5"
              >
                <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>Continue with Google</span>
              </button>

              <div className="relative flex items-center justify-center mb-5">
                <div className="w-full border-t border-[#E6E0D4]" />
                <span className="px-3 bg-white text-xs text-[#5C635E] whitespace-nowrap">
                  or with email
                </span>
                <div className="w-full border-t border-[#E6E0D4]" />
              </div>
            </>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {(mode === 'register-customer' || mode === 'register-business') && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[#1F2421] mb-1.5">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Jordan Taylor"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#B68F40]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#1F2421] mb-1.5">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+1 (555) 014-8920"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#B68F40]"
                  />
                </div>
              </>
            )}

            {mode !== 'reset-password' && (
              <div>
                <label className="block text-xs font-medium text-[#1F2421] mb-1.5">
                  Email Address
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#B68F40]"
                />
              </div>
            )}

            {(mode === 'login' ||
              mode === 'register-customer' ||
              mode === 'register-business') && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-medium text-[#1F2421]">Password</label>
                  {mode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMode('forgot-password');
                        setError(null);
                        setNotice(null);
                      }}
                      className="text-xs text-[#9E7A31] hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#B68F40]"
                />
              </div>
            )}

            {mode === 'reset-password' && (
              <>
                <div>
                  <label className="block text-xs font-medium text-[#1F2421] mb-1.5">
                    Reset Code (oobCode)
                  </label>
                  <input
                    type="text"
                    required
                    value={oobCode}
                    onChange={(e) => setOobCode(e.target.value)}
                    placeholder="Paste code from reset link"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#B68F40]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#1F2421] mb-1.5">
                    New Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#E6E0D4] rounded-lg focus:outline-none focus:border-[#B68F40]"
                  />
                </div>
              </>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 px-4 bg-[#1F2421] text-white text-sm font-medium rounded-lg hover:bg-[#323834] transition-colors disabled:opacity-60"
            >
              {loading
                ? 'Processing...'
                : mode === 'login'
                ? 'Sign In'
                : mode === 'register-customer'
                ? 'Create Customer Account'
                : mode === 'register-business'
                ? 'Continue to Business Setup'
                : mode === 'forgot-password'
                ? 'Send Reset Email'
                : 'Update Password'}
            </button>
          </form>

          {(mode === 'forgot-password' || mode === 'reset-password') && (
            <div className="mt-5 pt-4 border-t border-[#E6E0D4] flex items-center justify-between text-xs">
              <button
                type="button"
                onClick={() => setMode('login')}
                className="text-[#5C635E] hover:text-[#1F2421]"
              >
                Back to Sign In
              </button>
              {mode === 'forgot-password' && (
                <button
                  type="button"
                  onClick={() => setMode('reset-password')}
                  className="inline-flex items-center gap-1 text-[#9E7A31] hover:underline"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Have a reset code?</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
