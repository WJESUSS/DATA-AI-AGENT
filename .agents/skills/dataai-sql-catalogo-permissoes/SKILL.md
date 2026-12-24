---
name: dataai-sql-catalogo-permissoes
description: Implementar descoberta dinâmica do schema, cache de metadados por usuário e permissões por tabela e coluna para o SQL Inteligente do DATA AI AGENT (Fase 1).
---

# SQL Inteligente — catálogo, cache e permissões (Fase 1)

Use ao implementar ou alterar a descoberta de schema, o catálogo, o cache de metadados e a autorização de tabelas e colunas. Siga antes a skill `dataai-sql-inteligente` (análise prévia, aprovação, formato de entrega).

## Descoberta automática
Use SQLAlchemy Inspector, MetaData e recursos específicos do PostgreSQL (`pg_catalog`) quando necessário. Descubra, na **fonte de dados ativa**:
- schemas, tabelas, views, views materializadas, partições;
- colunas, tipos, nulabilidade, tipos personalizados, enums, arrays, JSON e JSONB;
- chaves primárias, chaves estrangeiras, índices, restrições;
- relacionamentos, inclusive **declarados por administrador** quando o banco não tem chaves estrangeiras.

Requisitos:
1. Descoberta dinâmica: tabela ou coluna nova aparece sem alterar código, após nova introspecção.
2. Respeita as permissões do usuário.
3. Não carregar o banco inteiro de uma vez: busca, paginação e carregamento sob demanda.
4. **Descoberta não é autorização.** Uma tabela só pode ser consultada se estiver autorizada.
5. Reutilizar o catálogo de dados existente; se não houver um reutilizável, criar um módulo independente que outras funcionalidades possam usar. Nada de segunda descoberta paralela.

## Cache
Chave do cache: **conexão + usuário ou papel + workspace + permissões**. Nunca compartilhar metadados entre usuários com permissões diferentes.
- TTL configurável, atualização manual, atualização sob demanda.
- Detecção de mudanças de schema e invalidação controlada.
- Se a atualização falhar, preservar o último catálogo válido e mostrar aviso.

## Permissões e segurança
O administrador controla o que cada papel pode consultar:
- allowlist de tabelas e de colunas;
- permissões por conexão e por workspace;
- classificação de colunas sensíveis, com ocultação ou mascaramento.

Regras:
- Toda autorização é validada **no backend**. O usuário não consulta tabela ou coluna não autorizada nem enviando a especificação manualmente pela API.
- Ao conectar, **verificar se o usuário do banco tem privilégio de escrita**; avisar ou bloquear conforme configuração.
- Sempre que possível, usar credenciais PostgreSQL somente de leitura.
- Nunca expor senhas, tokens ou detalhes internos da conexão, nem em logs.
- Isolamento por workspace.

## Dados exibidos
Cada tabela e coluna mostra nome amigável (apelido editável pelo administrador), nome técnico em detalhe secundário e descrição, quando existir.

## Testes obrigatórios
- Em banco de teste real: criar tabela e coluna, atualizar o catálogo, confirmar que aparecem sem alterar código.
- Usuário sem permissão não vê a tabela ou coluna no catálogo e é recusado ao consultá-la pela API.
- Dois usuários com permissões diferentes não compartilham cache.
- Falha de atualização preserva o último catálogo válido.
- Privilégio de escrita na conexão é detectado.
- Coluna sensível sai oculta ou mascarada.
- Isolamento entre workspaces.
- Regressão: funcionalidades existentes continuam passando.
