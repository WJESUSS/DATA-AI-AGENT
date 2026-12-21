import React, { useState } from 'react';
import { Save } from 'lucide-react';
import { usePlatform } from '../../context/PlatformContext';
import { PLATFORM_CONFIG } from '../../services/config';
import { Button, Panel, SectionHeader } from '../ui/Primitives';

export const SettingsView: React.FC = () => {
  const { settings, updateSettings, pushToast } = usePlatform();

  const [form, setForm] = useState(settings);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings(form);
    pushToast({
      type: 'success',
      title: 'Configurações salvas',
      message: 'Preferências atualizadas neste navegador.',
    });
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Configurações"
        description="Ajuste perfil, preferências da interface e acompanhe os pontos de integração preparados para backend, Gemini, SQL e Python."
        action={
          <Button size="sm" onClick={handleSave}>
            <Save className="w-4 h-4" />
            <span>Salvar alterações</span>
          </Button>
        }
      />

      <form onSubmit={handleSave} className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <Panel className="p-5 xl:col-span-7 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-white">Perfil do usuário</h2>
            <p className="text-xs text-[#A0A5B0] mt-0.5">
              Identificação exibida no cabeçalho e nos relatórios exportados.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1.5">Nome completo</label>
              <input
                value={form.userName}
                onChange={(e) => setForm({ ...form, userName: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1.5">Cargo / Função</label>
              <input
                value={form.userRole}
                onChange={(e) => setForm({ ...form, userRole: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1.5">E-mail</label>
              <input
                type="email"
                value={form.userEmail}
                onChange={(e) => setForm({ ...form, userEmail: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A0A5B0] mb-1.5">Organização</label>
              <input
                value={form.organization}
                onChange={(e) => setForm({ ...form, organization: e.target.value })}
                className="w-full h-10 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-white/[0.08] space-y-4">
            <div>
              <h2 className="text-base font-semibold text-white">Preferências do workspace</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-[#A0A5B0] mb-1.5">Gráfico padrão</label>
                <select
                  value={form.defaultChartType}
                  onChange={(e) =>
                    setForm({ ...form, defaultChartType: e.target.value as 'area' | 'bar' })
                  }
                  className="w-full h-10 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
                >
                  <option value="area">Área</option>
                  <option value="bar">Barras</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-[#A0A5B0] mb-1.5">Modo de execução</label>
                <select
                  value={form.apiMode}
                  onChange={(e) =>
                    setForm({ ...form, apiMode: e.target.value as 'local' | 'backend' })
                  }
                  className="w-full h-10 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] text-sm text-white focus:outline-none focus:border-[#00E5FF]"
                >
                  <option value="local">Local (somente navegador)</option>
                  <option value="backend">Backend integrado (/api/*)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 py-2">
              <div>
                <p className="text-sm text-white font-medium">Salvar histórico automaticamente</p>
                <p className="text-xs text-[#6E7484]">
                  Registra análises, consultas, execuções Python e relatórios na sessão.
                </p>
              </div>
              <input
                type="checkbox"
                checked={form.autoSaveHistory}
                onChange={(e) => setForm({ ...form, autoSaveHistory: e.target.checked })}
                className="w-4 h-4 accent-[#00E5FF] cursor-pointer"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-white/[0.06]">
              <div>
                <label className="block text-xs text-[#A0A5B0] mb-1.5">URL base da API</label>
                <input
                  value={form.backendBaseUrl}
                  onChange={(e) => setForm({ ...form, backendBaseUrl: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] font-mono text-xs text-white focus:outline-none focus:border-[#00E5FF]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#A0A5B0] mb-1.5">Endpoint Python</label>
                <input
                  value={form.pythonKernelUrl}
                  onChange={(e) => setForm({ ...form, pythonKernelUrl: e.target.value })}
                  className="w-full h-10 px-3 rounded-lg bg-[#0A0B10] border border-white/[0.1] font-mono text-xs text-white focus:outline-none focus:border-[#00E5FF]"
                />
              </div>
            </div>
          </div>
        </Panel>

        {/* Arquitetura de integrações (sem campos de API Key na UI!) */}
        <Panel className="p-5 xl:col-span-5 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-white">Integrações da arquitetura</h2>
            <p className="text-xs text-[#A0A5B0] mt-0.5 leading-relaxed">
              Chaves e credenciais sensíveis são sempre gerenciadas no servidor via variáveis de ambiente, nunca no navegador.
            </p>
          </div>

          <div className="divide-y divide-white/[0.06]">
            {PLATFORM_CONFIG.integrations.map((intg) => (
              <div key={intg.id} className="py-3.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-white">{intg.name}</span>
                  <span className="text-[11px] font-mono text-[#00E5FF]">
                    {intg.envVar}
                  </span>
                </div>
                <p className="text-xs text-[#A0A5B0] leading-relaxed">{intg.role}</p>
                <p className="text-[11px] text-[#6E7484]">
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
