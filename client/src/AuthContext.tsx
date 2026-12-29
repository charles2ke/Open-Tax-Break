import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { AuthUser } from './api';
import {
  getCurrentUser,
  login as apiLogin,
  logout as apiLogout,
  signup as apiSignup,
  verifyMfa as apiVerifyMfa,
} from './api';

interface AuthContextValue {
  user: AuthUser | undefined;
  isLoading: boolean;
  /** Resolves to true when a two-step code is still needed. */
  login: (email: string, password: string) => Promise<boolean>;
  verifyMfa: (code: string) => Promise<void>;
  /** Stores the account returned by a request that changed it. */
  updateUser: (user: AuthUser) => void;
  /** Reads the account again, e.g. after the email address was confirmed. */
  refreshUser: () => Promise<void>;
  signup: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    getCurrentUser()
      .then(setUser)
      .finally(() => setIsLoading(false));
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const loggedInUser = await apiLogin(email, password);
    if (!loggedInUser) return true;
    setUser(loggedInUser);
    return false;
  }, []);

  const verifyMfa = useCallback(async (code: string) => {
    setUser(await apiVerifyMfa(code));
  }, []);

  const refreshUser = useCallback(async () => {
    setUser(await getCurrentUser());
  }, []);

  const signup = useCallback(async (email: string, password: string) => {
    const newUser = await apiSignup(email, password);
    setUser(newUser);
  }, []);

  const logout = useCallback(async () => {
    await apiLogout();
    setUser(undefined);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        login,
        verifyMfa,
        updateUser: setUser,
        refreshUser,
        signup,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
