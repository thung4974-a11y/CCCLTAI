import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Button } from '../components/ui/Button';
import { Input } from '../components/ui/Input';
import { Mail, Lock, ArrowRight, Sparkles } from 'lucide-react';
import { PublicChatWidget } from '../components/ai/PublicChatWidget';
import logoImg from '../assets/logo.jpg';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) {
      setError('Vui lòng nhập đầy đủ Email và Mật khẩu.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      await login(email, password);
      navigate('/');
    } catch (err: any) {
      setError(
        err.response?.data?.message ||
        'Tài khoản hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7FAF7] flex flex-col justify-center items-center p-4 sm:p-6 relative overflow-hidden">
      {/* Background Decorative Nature Accents */}
      <div className="absolute -top-40 -left-40 w-96 h-96 bg-[#DCFCE7]/40 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -right-40 w-96 h-96 bg-[#ECFDF5] rounded-full blur-3xl pointer-events-none" />

      {/* Main Login Card Container */}
      <div className="w-full max-w-md bg-white rounded-lg shadow-md border border-[#E2E8E3] p-6 sm:p-8 relative z-10 animate-in fade-in zoom-in-95 duration-200">
        {/* Brand Header */}
        <div className="text-center mb-6 flex flex-col items-center">
          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full overflow-hidden shrink-0 aspect-square shadow-md ring-2 ring-[#166534]/20 bg-[#0D4A30] flex items-center justify-center mb-3">
            <img
              src={logoImg}
              alt="Mắt Xanh Việt Nam"
              className="w-full h-full object-cover rounded-full transition-transform duration-200 hover:scale-105"
            />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-[#17201A]">
            Tour<span className="text-[#166534]">OS</span>
          </h1>
        </div>

        {/* Error Alert */}
        {error && (
          <div className="mb-4 p-3 rounded-md bg-[#FEE2E2] border border-[#EF4444]/30 text-[#EF4444] text-xs font-medium flex items-center gap-2">
            <svg className="w-4 h-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
            <span>{error}</span>
          </div>
        )}

        {/* Login Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="Địa chỉ Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            icon={<Mail className="w-4 h-4" />}
            required
            autoComplete="email"
          />

          <Input
            label="Mật khẩu"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            icon={<Lock className="w-4 h-4" />}
            required
            autoComplete="current-password"
          />

          <div className="pt-2">
            <Button
              type="submit"
              variant="primary"
              size="lg"
              loading={loading}
              className="w-full justify-center"
              icon={<ArrowRight className="w-4 h-4" />}
            >
              {loading ? 'Đang đăng nhập...' : 'Đăng nhập vào hệ thống'}
            </Button>
          </div>
        </form>

        <div className="mt-4 pt-3 border-t border-[#E2E8E3] text-center">
          <Link
            to="/ai-demo"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#166534] hover:underline"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Mở bảng Demo Trợ lý AI (RAG, Agent &amp; Semantic Cache)</span>
          </Link>
        </div>
      </div>

      <PublicChatWidget />
    </div>
  );
}
