import React, { useState } from 'react';
import { Moon, Save, Sun, Trash2, Upload } from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { PLATFORM_CONFIG } from '../../services/config';
import { Button, Panel, SectionHeader } from '../ui/Primitives';

export const SettingsView: React.FC = () => {
  const { settings, updateSettings, pushToast, theme, setTheme } = usePlatform();

  const [form, setForm] = useState(() => ({
    ...settings,
    avatarUrl: settings.userAvatarUrl || settings.avatarUrl,
  }));

  const initials = form.userName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      pushToast({
        type: 'error',
        title: 'Arquivo inválido',
        message: 'Selecione uma imagem (PNG, JPG, WEBP...).',
      });
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      pushToast({
        type: 'error',
        title: 'Imagem muito grande',
        message: 'Use uma imagem de até 8 MB.',
      });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const min = Math.min(img.width, img.height);
        const sx = (img.width - min) / 2;
        const sy = (img.height - min) / 2;
        ctx.drawImage(img, sx, sy, min, min, 0, 0, size, size);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
        setForm((prev) => ({ ...prev, avatarUrl: dataUrl, userAvatarUrl: dataUrl }));
        updateSettings({ avatarUrl: dataUrl, userAvatarUrl: dataUrl });
        pushToast({
          type: 'success',
          title: 'Foto atualizada',
          message: 'Sua nova foto já está visível no cabeçalho.',
        });
      };
      img.onerror = () =>
        pushToast({
          type: 'error',
          title: 'Não foi possível ler a imagem',
          message: 'Tente outro arquivo.',
        });
      img.src = reader.result as string;
    };
    reader.onerror = () =>
      pushToast({
        type: 'error',
        title: 'Falha ao carregar o arquivo',
        message: 'Tente novamente.',
      });
    reader.readAsDataURL(file);
  };

  const handleRemoveAvatar = () => {
    setForm((prev) => ({ ...prev, avatarUrl: undefined, userAvatarUrl: undefined }));
    updateSettings({ avatarUrl: undefined, userAvatarUrl: undefined });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings({ ...form, theme });
    pushToast({
      type: 'success',
      title: 'Configurações salvas',
      message: 'Preferências atualizadas neste navegador.',
    });
  };

  const inputClass =
    'w-full h-10 px-3 rounded-lg bg-surface-inset border border-line text-sm text-ink placeholder:text-ink-subtle focus:outline-none focus:border-brand-blue transition-colors';

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Configurações"
        description="Ajuste perfil, tema visual claro/escuro e preferências da interface e integrações."
        action={
          <Button size="sm" onClick={handleSave}>
            <Save className="w-4 h-4" />
            <span>Salvar alterações</span>
          </Button>
        }
      />

      <form onSubmit={handleSave} className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <Panel className="p-5 sm:p-6 xl:col-span-7 space-y-6">
          {/* Tema Dark e Light */}
          <div className="pb-5 border-b border-line">
            <h2 className="text-base font-semibold text-ink">Aparência da interface</h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Alterne entre o modo escuro e o modo claro. A preferência é salva automaticamente neste navegador.
            </p>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-3 ${
                  theme === 'dark'
                    ? 'border-brand-blue bg-brand-blue-soft shadow-[0_8px_20px_-14px_rgba(65,105,255,0.6)]'
                    : 'border-line bg-surface-inset hover:border-line-strong'
                }`}
              >
                <div className="w-10 h-10 rounded-lg bg-[#090B16] border border-[#4169FF]/40 flex items-center justify-center shrink-0">
                  <Moon className="w-4 h-4 text-[#9B5CFF]" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">Modo escuro</p>
                  <p className="text-[11px] text-ink-muted truncate">
                    Fundo grafite #090B16 · cards #151B2D
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer flex items-center gap-3 ${
                  theme === 'light'
                    ? 'border-brand-blue bg-brand-blue-soft shadow-[0_8px_20px_-14px_rgba(65,105,255,0.45)]'
                    : 'border-line bg-surface-inset hover:border-line-strong'
                }`}
              >
                <div className="w-10 h-10 rounded-lg bg-[#F3F5FC] border border-[#4169FF]/35 flex items-center justify-center shrink-0">
                  <Sun className="w-4 h-4 text-[#4169FF]" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">Modo claro</p>
                  <p className="text-[11px] text-ink-muted truncate">
                    Fundo claro #F3F5FC · cards #FFFFFF
                  </p>
                </div>
              </button>
            </div>
          </div>

          <div>
            <h2 className="text-base font-semibold text-ink">Perfil do usuário</h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Identificação exibida no cabeçalho e nos relatórios exportados.
            </p>
          </div>

          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-full overflow-hidden border border-brand-blue/40 bg-surface-inset shrink-0 flex items-center justify-center">
              {form.avatarUrl ? (
                <img
                  src={form.avatarUrl}
                  alt="Foto do usuário"
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-lg font-semibold text-ink">{initials}</span>
              )}
            </div>
            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <label
                  htmlFor="avatar-upload"
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-surface-elevated border border-line text-xs font-medium text-ink hover:border-brand-blue transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-brand-blue" />
                  {form.avatarUrl ? 'Alterar foto' : 'Adicionar foto'}
                </label>
                <input
                  id="avatar-upload"
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarChange}
                  className="hidden"
                />
                {form.avatarUrl && (
                  <button
                    type="button"
                    onClick={handleRemoveAvatar}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-line text-xs font-medium text-ink-muted hover:text-status-danger hover:border-rose-500/40 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remover
                  </button>
                )}
              </div>
              <p className="text-[11px] text-ink-subtle">
                PNG, JPG ou WebP até 8 MB. A imagem é otimizada e salva neste navegador.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-ink-muted mb-1.5">Nome completo</label>
              <input
                value={form.userName}
                onChange={(e) => setForm({ ...form, userName: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs text-ink-muted mb-1.5">Cargo / Função</label>
              <input
                value={form.userRole}
                onChange={(e) => setForm({ ...form, userRole: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs text-ink-muted mb-1.5">E-mail</label>
              <input
                type="email"
                value={form.userEmail}
                onChange={(e) => setForm({ ...form, userEmail: e.target.value })}
                className={inputClass}
              />
            </div>
            <div>
              <label className="block text-xs text-ink-muted mb-1.5">Organização</label>
              <input
                value={form.organization}
                onChange={(e) => setForm({ ...form, organization: e.target.value })}
                className={inputClass}
              />
            </div>
          </div>

          <div className="pt-4 border-t border-line space-y-4">
            <h2 className="text-base font-semibold text-ink">Preferências do workspace</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-ink-muted mb-1.5">Gráfico padrão</label>
                <select
                  value={form.defaultChartType}
                  onChange={(e) =>
                    setForm({ ...form, defaultChartType: e.target.value as 'area' | 'bar' })
                  }
                  className={inputClass}
                >
                  <option value="area">Área</option>
                  <option value="bar">Barras</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-ink-muted mb-1.5">Modo de execução</label>
                <select
                  value={form.apiMode}
                  onChange={(e) =>
                    setForm({ ...form, apiMode: e.target.value as 'local' | 'backend' })
                  }
                  className={inputClass}
                >
                  <option value="local">Local (somente navegador)</option>
                  <option value="backend">Backend integrado (/api/*)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 py-2">
              <div>
                <p className="text-sm text-ink font-medium">Salvar histórico automaticamente</p>
                <p className="text-xs text-ink-subtle">
                  Registra análises, consultas, execuções Python e relatórios na sessão.
                </p>
              </div>
              <input
                type="checkbox"
                checked={form.autoSaveHistory}
                onChange={(e) => setForm({ ...form, autoSaveHistory: e.target.checked })}
                className="w-4 h-4 accent-[#4169FF] cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-line">
              <div>
                <label className="block text-xs text-ink-muted mb-1.5">URL base da API</label>
                <input
                  value={form.backendBaseUrl}
                  onChange={(e) => setForm({ ...form, backendBaseUrl: e.target.value })}
                  className={`${inputClass} font-mono text-xs`}
                />
              </div>
              <div>
                <label className="block text-xs text-ink-muted mb-1.5">Endpoint Python</label>
                <input
                  value={form.pythonKernelUrl}
                  onChange={(e) => setForm({ ...form, pythonKernelUrl: e.target.value })}
                  className={`${inputClass} font-mono text-xs`}
                />
              </div>
            </div>
          </div>
        </Panel>

        <Panel className="p-5 sm:p-6 xl:col-span-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-ink">Integrações da arquitetura</h2>
            <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
              Chaves e credenciais sensíveis são sempre gerenciadas no servidor via variáveis de ambiente, nunca no navegador.
            </p>
          </div>

          <div className="divide-y divide-line">
            {PLATFORM_CONFIG.integrations.map((intg) => (
              <div key={intg.id} className="py-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-ink">{intg.name}</span>
                  <span className="text-[11px] font-mono text-brand-blue">
                    {intg.envVar}
                  </span>
                </div>
                <p className="text-xs text-ink-muted leading-relaxed">{intg.role}</p>
                <p className="text-[11px] text-ink-subtle">
                  Rota: <span className="font-mono">{intg.targetRoute}</span> · {intg.stageStatus}
                </p>
              </div>
            ))}
          </div>
        </Panel>
      </form>
    </div>
  );
};
