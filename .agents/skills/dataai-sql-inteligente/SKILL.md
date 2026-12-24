---
name: dataai-sql-inteligente
description: Coordenar a implementação do módulo SQL Inteligente do DATA AI AGENT (construtor visual, busca por IA e editor SQL) em fases, com análise prévia, regras de segurança e formato de entrega.
---

# SQL Inteligente — skill orquestradora

Use esta skill ao trabalhar em qualquer parte do módulo **SQL Inteligente** dentro da área de Consultas SQL. Ela define o processo, as regras e as fases. O detalhe técnico está em três skills complementares: `dataai-sql-catalogo-permissoes`, `dataai-sql-compilador-execucao` e `dataai-sql-interface-ia`. Carregue a que corresponde à fase em andamento.

## O módulo
Três modos de uso: (1) construtor visual, (2) busca inteligente em linguagem natural com IA, (3) editor SQL. Os três compartilham o **mesmo catálogo dinâmico, permissões, compilador, mecanismo de execução e controles de segurança**. A primeira versão funciona com PostgreSQL, com adaptadores de dialeto para outros bancos depois.

## Regra principal: analisar antes de implementar
Na primeira interação, execute **somente a Etapa A (análise)**, sem alterar nenhum arquivo:
1. Leia integralmente o `CLAUDE.md`.
2. Analise a arquitetura e os módulos existentes.
3. Identifique a conexão ativa com o banco e os mecanismos atuais de consulta SQL.
4. Analise o catálogo de dados e a descoberta de schema existentes.
5. Verifique autenticação e permissões.
6. Analise o frontend e a página atual de Consultas SQL.
7. Verifique o estado atual de testes, lint e build (saída real).

Apresente: arquitetura atual, o que pode ser reaproveitado, arquivos a modificar, novos módulos realmente necessários, riscos, possíveis conflitos, estratégia e critérios de validação. **Aguarde aprovação explícita.** Depois implemente uma fase por vez e espere autorização para avançar.

## Princípios
- Nenhum nome de tabela, coluna ou relacionamento fixo no código. Nada presumido.
- Não criar conexão paralela, página desnecessária nem funcionalidade duplicada. O módulo é um modo dentro de Consultas SQL.
- Reaproveitar: conexões SQLAlchemy, catálogo, autenticação, permissões, histórico, auditoria, linhagem, componentes visuais e APIs existentes.
- Nenhum dado fictício na aplicação; mocks só em testes automatizados.
- Toda validação e autorização acontece no backend. O frontend nunca é a barreira.
- Somente leitura. A IA nunca executa SQL diretamente.

## Fases (uma por vez, com aprovação entre elas)
1. **Catálogo dinâmico** (skill `dataai-sql-catalogo-permissoes`): descoberta, cache, permissões, relacionamentos, atualização.
2. **Especificação e compilador** (skill `dataai-sql-compilador-execucao`): contrato versionado, validação, SQLAlchemy Core, adaptador de dialeto, testes de injeção e correção.
3. **Execução segura** (mesma skill): read-only, timeout, EXPLAIN, limites, paginação, auditoria, linhagem.
4. **Construtor visual** (skill `dataai-sql-interface-ia`).
5. **Busca inteligente com IA** (mesma skill): usa o mesmo compilador e os mesmos controles.
6. **Editor SQL** (mesma skill): integração ao editor existente, autocomplete, validação.
7. **Resultados e finalização** (mesma skill): tabelas, KPIs, gráficos, exportação, consultas salvas, auditoria, linhagem, regressão.

## Formato de entrega de cada fase
1. Resumo do que foi implementado.
2. Arquivos criados e arquivos modificados.
3. Decisões técnicas e por quê.
4. Critérios de aceite atendidos, um a um, com evidência.
5. Comandos usados e **saída real** de `npm run lint`, `npm test`, `npm run build` e dos testes do backend, conforme a arquitetura real.
6. Riscos conhecidos e pendências.
7. Procedimento de reversão.

Se algum comando falhar, a fase não está concluída. Não declare teste aprovado sem tê-lo executado. Não avance sem aprovação.

## Restrições absolutas
- Não alterar arquivos durante a análise inicial.
- Não implementar tudo de uma vez.
- Não criar tabelas ou colunas fictícias nem usar nomes fixos.
- Não presumir relacionamentos nem criar conexões paralelas.
- Não duplicar nem remover funcionalidades; não mudar regras de negócio sem autorização.
- Não executar escrita pelo SQL Inteligente nem permitir que a IA execute SQL.
- Não guardar segredos no frontend nem credenciais em localStorage.
- Não ignorar permissões.
- Não usar mocks na aplicação.

## Resultado esperado
O usuário consegue: fazer SELECT, pesquisar registros por nome, data, identificador ou valor, filtrar, contar, somar, calcular médias, agrupar, comparar períodos, relacionar tabelas, perguntar em português com IA, ver tabelas e gráficos, consultar o SQL gerado e usar o editor SQL. Tudo com dados reais da fonte ativa e respeitando permissões.
