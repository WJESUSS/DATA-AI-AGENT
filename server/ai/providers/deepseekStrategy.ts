import { AICapabilities, AIProviderRuntimeConfig } from '../schemas/providerConfig.ts';
import { fetchTransport, HttpTransport } from '../shared/http.ts';
import { OpenAICompatibleStrategy } from './shared/openAiCompatible.ts';

export class DeepSeekStrategy extends OpenAICompatibleStrategy {
  readonly id = 'deepseek' as const;
  readonly label = 'DeepSeek';

  constructor(runtime: AIProviderRuntimeConfig, transport: HttpTransport = fetchTransport) {
    super(runtime, transport);
  }

  getCapabilities(): AICapabilities {
    return {
      provider: this.id,
      models: [this.runtime.model],
      capabilities: [
        'text',
        'json',
        'analysis',
        'sql',
        'python',
        'interpretation',
        'reasoning',
      ],
      supportsJsonMode: true,
      supportsToolCalling: false,
      maxContextTokens: 64_000,
      modalities: ['text'],
      notes: 'API compatível com Chat Completions; sem envio de ferramentas nesta integração.',
    };
  }
}
