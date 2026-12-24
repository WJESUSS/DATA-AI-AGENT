import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  auth,
  deleteWorkspaceItem,
  fetchUserProfile,
  listWorkspaceItems,
  saveWorkspaceItem,
  signInWithGooglePopup,
  signOutFirebase,
  testConnection,
  upsertUserProfile,
  type CloudUserProfile,
  type CloudUserProfilePatch,
  type CloudWorkspaceItem,
  type CloudWorkspaceItemInput,
} from '../services/firebase';
import { syncStorageNamespace } from '../services/storage';
import { usePlatform } from './PlatformContext';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  authLoading: boolean;
  authError: string | null;
  cloudOnline: boolean;
  cloudSyncing: boolean;
  cloudProfile: CloudUserProfile | null;
  cloudItems: CloudWorkspaceItem[];
  lastSyncedAt: string | null;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  refreshCloudData: () => Promise<void>;
  syncPreferencesToCloud: (patch: CloudUserProfilePatch) => Promise<void>;
  saveItemToCloud: (input: CloudWorkspaceItemInput) => Promise<CloudWorkspaceItem | null>;
  deleteItemFromCloud: (itemId: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function formatAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code)
      : '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Login cancelado antes da conclusão.';
  }
  if (code === 'auth/popup-blocked') {
    return 'O navegador bloqueou a janela de login. Permita pop-ups para continuar.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Este domínio ainda não está autorizado no Firebase Authentication.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Falha de conexão ao autenticar com o Google.';
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return 'Não foi possível concluir o login com o Google.';
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    settings,
    theme,
    setTheme,
    updateSettings,
    pushToast,
    hasDemoData,
    setCloudSyncHandler,
  } = usePlatform();

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [cloudOnline, setCloudOnline] = useState(true);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudProfile, setCloudProfile] = useState<CloudUserProfile | null>(null);
  const [cloudItems, setCloudItems] = useState<CloudWorkspaceItem[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const cloudProfileRef = useRef<CloudUserProfile | null>(null);
  const settingsRef = useRef(settings);
  const themeRef = useRef(theme);
  const userRef = useRef<User | null>(null);
  const hasDemoRef = useRef(hasDemoData);
  const hydratingFromCloudRef = useRef(false);

  cloudProfileRef.current = cloudProfile;
  settingsRef.current = settings;
  themeRef.current = theme;
  userRef.current = user;
  hasDemoRef.current = hasDemoData;

  useEffect(() => {
    let active = true;
    if (!user) {
      setCloudOnline(true);
      return () => {
        active = false;
      };
    }
    void testConnection().then((ok) => {
      if (active) setCloudOnline(ok);
    });
    return () => {
      active = false;
    };
  }, [user]);

  const hydrateFromCloud = useCallback(
    async (firebaseUser: User, applyToLocal: boolean) => {
      if (!firebaseUser.emailVerified) {
        setAuthError('Sua conta Google precisa ter o e-mail verificado para sincronizar na nuvem.');
        return;
      }

      setCloudSyncing(true);
      setAuthError(null);
      try {
        const itemsPromise = listWorkspaceItems(firebaseUser.uid);
        let profile = await fetchUserProfile(firebaseUser.uid);
        if (!profile) {
          const currentSettings = settingsRef.current;
          const localEmail = currentSettings.userEmail?.trim().toLowerCase() || '';
          const accountEmail = firebaseUser.email?.trim().toLowerCase() || '';
          // Só reaproveita o estado local se ele pertence à conta logada. Sem isso,
          // uma conta nova herda nome/e-mail/cargo/preferências do usuário anterior.
          const localBelongsToUser = Boolean(localEmail) && localEmail === accountEmail;
          const localRole = currentSettings.userRole?.trim() || '';
          profile = await upsertUserProfile(
            firebaseUser,
            {
              displayName: localBelongsToUser
                ? currentSettings.userName
                : firebaseUser.displayName || 'Analista de Dados',
              email: firebaseUser.email || currentSettings.userEmail,
              role: localBelongsToUser
                ? localRole.toLowerCase() === 'engenheiro de dados'
                  ? 'Analista de Dados'
                  : localRole || 'Analista de Dados'
                : 'Analista de Dados',
              organization: localBelongsToUser ? currentSettings.organization : '',
              theme: themeRef.current,
              defaultChartType: localBelongsToUser ? currentSettings.defaultChartType : 'area',
              autoSaveHistory: localBelongsToUser ? currentSettings.autoSaveHistory : true,
            },
            null
          );
        }

        const items = await itemsPromise;

        setCloudProfile(profile);
        setCloudItems(items);
        setLastSyncedAt(new Date().toISOString());

        if (applyToLocal) {
          hydratingFromCloudRef.current = true;
          updateSettings({
            userName: profile.displayName || firebaseUser.displayName || settingsRef.current.userName,
            userEmail: profile.email || firebaseUser.email || settingsRef.current.userEmail,
            userRole: profile.role || settingsRef.current.userRole,
            organization: profile.organization || settingsRef.current.organization,
            defaultChartType: profile.defaultChartType,
            autoSaveHistory: profile.autoSaveHistory,
            theme: profile.theme,
          });
          if (profile.theme !== themeRef.current) {
            setTheme(profile.theme);
          }
          window.setTimeout(() => {
            hydratingFromCloudRef.current = false;
          }, 120);
        }
      } catch (error) {
        setAuthError(
          error instanceof Error
            ? 'Não foi possível sincronizar seus dados na nuvem neste momento.'
            : 'Erro ao conectar com o Firestore.'
        );
      } finally {
        setCloudSyncing(false);
      }
    },
    [setTheme, updateSettings]
  );

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      // Isola o workspace local por conta: ao trocar de usuário, o storage muda
      // de namespace e a página recarrega reidratando os dados daquela conta.
      if (syncStorageNamespace(firebaseUser?.uid ?? null)) {
        window.location.reload();
        return;
      }
      setUser(firebaseUser);
      setAuthReady(true);
      if (firebaseUser) {
        void hydrateFromCloud(firebaseUser, true);
      } else {
        setCloudProfile(null);
        setCloudItems([]);
        setLastSyncedAt(null);
        setAuthError(null);
      }
    });
    return () => unsubscribe();
  }, [hydrateFromCloud]);

  const syncPreferencesToCloud = useCallback(async (patch: CloudUserProfilePatch) => {
    const currentUser = userRef.current;
    if (!currentUser || !currentUser.emailVerified || hydratingFromCloudRef.current) return;
    setCloudSyncing(true);
    try {
      const updated = await upsertUserProfile(currentUser, patch, cloudProfileRef.current);
      setCloudProfile(updated);
      setLastSyncedAt(new Date().toISOString());
    } catch {
      setAuthError('Falha ao salvar suas preferências na nuvem.');
    } finally {
      setCloudSyncing(false);
    }
  }, []);

  // Sincroniza alterações de tema quando autenticado (ignora primeira hidratação e no-ops)
  useEffect(() => {
    if (!user || !cloudProfile || hydratingFromCloudRef.current) return;
    if (cloudProfile.theme === theme) return;
    void syncPreferencesToCloud({ theme });
  }, [cloudProfile, syncPreferencesToCloud, theme, user]);

  const saveItemToCloud = useCallback(
    async (input: CloudWorkspaceItemInput): Promise<CloudWorkspaceItem | null> => {
      const currentUser = userRef.current;
      if (!currentUser || !currentUser.emailVerified) return null;
      try {
        const saved = await saveWorkspaceItem(currentUser.uid, input);
        setCloudItems((prev) => [saved, ...prev.filter((i) => i.id !== saved.id)].slice(0, 50));
        setLastSyncedAt(new Date().toISOString());
        return saved;
      } catch {
        return null;
      }
    },
    []
  );

  const deleteItemFromCloud = useCallback(
    async (itemId: string) => {
      const currentUser = userRef.current;
      if (!currentUser || !currentUser.emailVerified) return;
      try {
        await deleteWorkspaceItem(currentUser.uid, itemId);
        setCloudItems((prev) => prev.filter((item) => item.id !== itemId));
        setLastSyncedAt(new Date().toISOString());
      } catch {
        pushToast({
          type: 'error',
          title: 'Falha ao remover item',
          message: 'Não foi possível excluir o registro da nuvem.',
        });
      }
    },
    [pushToast]
  );

  // Registra o sink de nuvem para salvar registros reais automaticamente quando autenticado
  useEffect(() => {
    if (!user || !cloudProfile || !settings.autoSaveHistory) {
      setCloudSyncHandler(null);
      return;
    }
    setCloudSyncHandler((item) => {
      if (hasDemoRef.current) return;
      void saveItemToCloud(item);
    });
    return () => {
      setCloudSyncHandler(null);
    };
  }, [cloudProfile, saveItemToCloud, setCloudSyncHandler, settings.autoSaveHistory, user]);

  const signInWithGoogle = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await signInWithGooglePopup();
      pushToast({
        type: 'success',
        title: 'Conectado com o Google',
        message: 'Suas preferências e histórico real serão sincronizados na nuvem.',
      });
    } catch (error) {
      const msg = formatAuthError(error);
      setAuthError(msg);
      if (!msg.toLowerCase().includes('cancelado')) {
        pushToast({
          type: 'error',
          title: 'Falha no login',
          message: msg,
        });
      }
    } finally {
      setAuthLoading(false);
    }
  }, [pushToast]);

  const signOutUser = useCallback(async () => {
    setAuthLoading(true);
    try {
      await signOutFirebase();
      pushToast({
        type: 'info',
        title: 'Sessão encerrada',
        message: 'Você continua usando o workspace localmente.',
      });
    } catch {
      pushToast({
        type: 'error',
        title: 'Erro ao sair',
        message: 'Tente encerrar a sessão novamente.',
      });
    } finally {
      setAuthLoading(false);
    }
  }, [pushToast]);

  const refreshCloudData = useCallback(async () => {
    const currentUser = userRef.current;
    if (!currentUser) return;
    await hydrateFromCloud(currentUser, true);
    pushToast({
      type: 'success',
      title: 'Sincronização concluída',
      message: 'Perfil e registros atualizados com a nuvem.',
    });
  }, [hydrateFromCloud, pushToast]);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        authLoading,
        authError,
        cloudOnline,
        cloudSyncing,
        cloudProfile,
        cloudItems,
        lastSyncedAt,
        signInWithGoogle,
        signOutUser,
        refreshCloudData,
        syncPreferencesToCloud,
        saveItemToCloud,
        deleteItemFromCloud,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider');
  return ctx;
}
