import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';

import { auth } from '../lib/firebase';
import {
  onAuthStateChanged,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  signInAnonymously,
  updateProfile
} from 'firebase/auth';
import { motion, AnimatePresence } from 'framer-motion';

import PageLoader from '../components/PageLoader';

const AuthContext = createContext({
  user: null,
  loading: true,
  loginWithGoogle: async () => { },
  loginAsGuest: async () => { },
  updateDisplayName: async () => { },
  logout: async () => { }
});

const googleProvider = new GoogleAuthProvider();

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    // AuthProvider check failed
  }
  return context || {};
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(() => {
    if (typeof window !== 'undefined') {
      const hasSeen = sessionStorage.getItem('ipl_has_seen_loader');
      if (hasSeen) return false;
    }
    return true;
  });

  const markLoaderSeen = useCallback(() => {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('ipl_has_seen_loader', 'true');
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setUser(user);
      if (user) {
        try {
          const token = await user.getIdToken();
          const response = await fetch('/api/ensure-supabase-claim', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` }
          });
          if (response.ok) {
            const result = await response.json();
            if (result.refreshToken) await user.getIdToken(true);
          } else {
            console.warn('[Auth] Supabase sticker access could not be initialized.');
          }
        } catch (error) {
          console.warn('[Auth] Supabase sticker access setup failed:', error?.message || error);
        }
      }
      const isLandingPage = typeof window !== 'undefined' && window.location.pathname === '/';
      if (!isLandingPage) setTimeout(markLoaderSeen, 1500);
    });

    return unsubscribe;
  }, [markLoaderSeen]);

  // Listen to manual skip/continue event from PageLoader
  useEffect(() => {
    const handleSkip = () => {
      markLoaderSeen();
    };
    document.addEventListener('skipIntro', handleSkip);
    return () => document.removeEventListener('skipIntro', handleSkip);
  }, [markLoaderSeen]);


  const loginWithGoogle = async () => {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  };

  const loginAsGuest = async (displayName) => {
    const result = await signInAnonymously(auth);
    await updateProfile(result.user, { displayName });
    // Keep the original Firebase User instance. Spreading it into a plain object
    // strips prototype methods such as getIdToken(), which breaks server-token
    // authentication when a guest starts or joins a room.
    setUser(result.user);
    return result.user;
  };

  const updateDisplayName = async (displayName) => { const cleanName = String(displayName || '').trim().replace(/\s+/g, ' ').slice(0, 32); if (!user || !cleanName) throw new Error('Enter a valid name (1–32 characters).'); await updateProfile(user, { displayName: cleanName }); setUser(Object.assign(Object.create(Object.getPrototypeOf(user)), user)); return cleanName; };

  const logout = () => signOut(auth);

  const value = {
    user,
    loading,
    loginWithGoogle,
    loginAsGuest,
    updateDisplayName,
    logout
  };

  return (
    <AuthContext.Provider value={value}>
      <AnimatePresence mode="wait">
        {loading ? (
          <motion.div
            key="loader"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.3, ease: "easeIn" }}
            className="fixed inset-0 z-[9999]"
          >
            <PageLoader />
          </motion.div>
        ) : (
          <motion.div
            key="content"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.4, ease: "easeOut" }}
          >
            {children}
          </motion.div>
        )}
      </AnimatePresence>
    </AuthContext.Provider>
  );
};
