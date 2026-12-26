import { createContext, useContext, useState, useEffect, ReactNode } from "react";
import api, { authApi } from "../lib/api";

export type Role = "founder" | "lead_sale" | "lead_hdv" | "nv_sale" | "nv_hdv" | "operations";

export interface User {
  id: number;
  full_name: string;
  email: string;
  phone?: string;
  role: Role;
  level?: string;
  department?: string;
  status?: string;
  avatar_initials?: string;
  avatar_color?: string;
  team_id?: number;
  team_name?: string;
  joined_date?: string;
  citizen_id?: string;
  citizen_id_masked?: string;
  is_team_leader?: boolean;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  updateProfile: (data: { phone?: string; email?: string; full_name?: string; citizen_id?: string }) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => {
    const token = localStorage.getItem("touros_token");
    const raw = localStorage.getItem("touros_user");
    if (token && raw) {
      try {
        return JSON.parse(raw);
      } catch (e) {
        return null;
      }
    }
    return null;
  });
  const [loading, setLoading] = useState<boolean>(false);

  const verifySession = async () => {
    const token = localStorage.getItem("touros_token");
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }

    if (token.startsWith("demo_jwt_token_") || token.startsWith("local_demo_")) {
      setLoading(false);
      return;
    }

    try {
      const { data } = await authApi.getMe();
      if (data?.data || data?.user) {
        const verifiedUser = data.data || data.user;
        localStorage.setItem("touros_user", JSON.stringify(verifiedUser));
        setUser(verifiedUser);
      }
    } catch (err) {
      console.warn("Session verification offline or expired");
      const raw = localStorage.getItem("touros_user");
      if (!raw) {
        localStorage.removeItem("touros_token");
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const token = localStorage.getItem("touros_token");
    if (token) {
      verifySession();
    } else {
      setUser(null);
    }
  }, []);

  async function login(email: string, password: string) {
    setLoading(true);
    try {
      const { data } = await api.post("/auth/login", { email, password });
      if (data?.token && data?.user) {
        localStorage.setItem("touros_token", data.token);
        localStorage.setItem("touros_user", JSON.stringify(data.user));
        setUser(data.user);
        return;
      }
      throw new Error(data?.message || "Đăng nhập thất bại");
    } finally {
      setLoading(false);
    }
  }

  function logout() {
    try {
      authApi.logout();
    } catch (e) {}
    localStorage.removeItem("touros_token");
    localStorage.removeItem("touros_user");
    setUser(null);
  }

  async function refreshUser() {
    await verifySession();
  }

  async function updateProfile(data: { phone?: string; email?: string; full_name?: string }) {
    try {
      const res = await authApi.updateProfile(data);
      if (res.data?.user) {
        localStorage.setItem("touros_user", JSON.stringify(res.data.user));
        setUser(res.data.user);
      }
    } catch (e) {
      // Local fallback
      setUser((prev) => {
        if (!prev) return null;
        const updated = { ...prev, ...data };
        localStorage.setItem("touros_user", JSON.stringify(updated));
        return updated;
      });
      throw e;
    }
  }

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshUser, updateProfile }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
