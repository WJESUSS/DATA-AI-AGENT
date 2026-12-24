---
name: dataai-sql-compilador-execucao
description: Implementar o contrato estruturado de consultas, o compilador SQLAlchemy Core, JOINs seguros, execução somente leitura, auditoria, linhagem e exportação do SQL Inteligente do DATA AI AGENT (Fases 2 e 3).
---

# SQL Inteligente — compilador e execução segura (Fases 2 e 3)

Use ao implementar o contrato de consultas, a geração de SQL, os JOINs, a execução, a auditoria e a exportação. Siga antes a skill `dataai-sql-inteligente`. Depende do catálogo e das permissões da skill `dataai-sql-catalogo-permissoes`.

## Contrato estruturado e versionado
Validado com **Zod** no backend. Campos: `source`, `base_table`, `select`, `joins`, `filters`, `group_by`, `having`, `calculated`, `order_by`, `limit`, `page`.
- Filtros com grupos **AND e OR**.
- Operadores: igual, diferente, maior, menor, maior ou igual, menor ou igual, entre, em lista, contém, começa com, termina com, é nulo, não é nulo.
- Agrupamento por coluna ou por data (dia, semana, mês, trimestre, ano).
- Cálculos estruturados (soma, diferença, multiplicação, divisão, percentual, razão). **Sem expressões SQL livres e sem texto livre em cálculos.**

## Compilador
Para cada especificação:
1. Validar identificadores contra o catálogo autorizado do usuário.
2. Conferir permissões.
3. Validar tipos de dados, relacionamentos e operadores.
4. Gerar a consulta com **SQLAlchemy Core**, usando `bindparam` para todos os valores.
5. Retornar o SQL legível, apenas para exibição e para abrir no editor em modo somente leitura.
6. Impedir qualquer identificador não autorizado.

Sem concatenação insegura de SQL. As funções dependem dos tipos reais: SUM e AVG só numéricos; MIN e MAX para tipos compatíveis; COUNT de registros ou valores; COUNT DISTINCT para distintos.

Isolar a geração atrás de um **adaptador de dialeto** (PostgreSQL primeiro).

## JOINs e correção dos resultados
- Só relacionamentos existentes ou declarados pelo administrador; nunca JOIN sem relacionamento válido. Tipos: INNER e LEFT.
- Se houver mais de um relacionamento entre duas tabelas, o usuário escolhe.
- Limite configurável de tabelas por consulta; prevenção de produto cartesiano; validação de cardinalidade (1:1, 1:N, N:N quando possível).
- **Alerta de fan-out:** quando uma agregação puder multiplicar valores por causa do JOIN, avisar ("Esta consulta pode duplicar valores devido ao relacionamento entre as tabelas") e sugerir COUNT DISTINCT, agregação antes do JOIN ou reestruturação. A correção dos cálculos é prioridade.

## Execução segura
Usar a conexão SQLAlchemy existente, sem conexão paralela.
- Transação somente leitura (`SET TRANSACTION READ ONLY`) e `statement_timeout`.
- Cancelamento no banco de consultas abandonadas.
- Limite máximo de linhas no servidor, imposto independentemente do frontend.
- Paginação estável com ordenação determinística (desempate por chave primária); evitar `COUNT(*)` total desnecessário; ao atingir o limite, mostrar "Mais de N registros encontrados" com N vindo da configuração real.
- **EXPLAIN** para estimar custo antes de executar; recusar acima do limite configurado e explicar como reduzir. **Nunca usar `EXPLAIN ANALYZE`** como estimativa, porque ele executa a consulta.
- Rate limit, controle de concorrência e tratamento padronizado de erros.
- Nunca expor senhas, credenciais, tokens ou detalhes internos; nada sensível nos logs.

## Histórico, auditoria e linhagem
Integrar com os mecanismos existentes. Registrar: usuário, workspace, fonte, tabelas, colunas, filtros, operações, duração, quantidade de registros, SQL gerado e origem (visual, IA ou editor). **Não registrar valores sensíveis de filtros nem credenciais.** O resultado tem linhagem. Consultas salvas e histórico respeitam isolamento por workspace e permissões.

## Exportação CSV
Quando autorizada: streaming, mesmas permissões, mesmo limite de linhas e mesma validação, auditoria da exportação e proteção contra exportar dados sensíveis. Nunca criar exportação que ignore as regras da consulta original.

## Testes obrigatórios
- **Compilador:** SELECT simples, filtros, AND/OR, COUNT, SUM, AVG, MIN, MAX, GROUP BY, HAVING, JOIN, agrupamento por data, colunas calculadas, ordenação, paginação (especificação de entrada e SQL esperado).
- **Segurança:** SQL injection, identificadores maliciosos, colunas e tabelas não autorizadas, tentativas de escrita, múltiplas instruções, contorno do frontend, acesso entre workspaces.
- **Correção:** comparar agregações e JOINs com cálculo independente em Pandas sobre os mesmos dados; testar os casos de fan-out.
- **Execução:** timeout, cancelamento, limite de linhas, EXPLAIN, paginação, rate limit, concorrência, transação read-only.
- **Regressão** e saída real de `lint`, `test` e `build`.
