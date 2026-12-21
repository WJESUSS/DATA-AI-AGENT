import { AICapabilities, AIProviderRuntimeConfig } from '../schemas/providerConfig.ts';
import { fetchTransport, HttpTransport } from '../shared/http.ts';
import { OpenAICompatibleStrategy } from './shared/openAiCompatible.ts';

export class OpenAIStrategy extends OpenAICompatibleStrategy {
  readonly id = 'openai' as const;
  readonly label = 'ChatGPT (OpenAI)';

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
        'report',
        'reasoning',
        'tools',
        'vision',
      ],
      supportsJsonMode: true,
      supportsToolCalling: true,
      maxContextTokens: 128_000,
      modalities: ['text', 'image', 'file'],
      notes: 'Integração via API Chat Completions da OpenAI.',
    };
  }
}
