---
name: dataai-sql-interface-ia
description: Implementar o construtor visual, a busca inteligente por IA, o editor SQL e a apresentação de resultados do SQL Inteligente do DATA AI AGENT (Fases 4 a 7).
---

# SQL Inteligente — interface, busca por IA, editor e resultados (Fases 4 a 7)

Use ao implementar a interface dos três modos e a apresentação dos resultados. Siga antes a skill `dataai-sql-inteligente`. Depende do catálogo (`dataai-sql-catalogo-permissoes`) e do compilador e execução (`dataai-sql-compilador-execucao`). Respeite o `DESIGN.md`, o design system e as skills de design do projeto; não crie identidade visual paralela.

## Estrutura
Dentro da área **Consultas SQL**, três modos que compartilham a mesma fonte ativa, catálogo, permissões e mecanismo de execução:
1. Construtor visual.
2. Busca inteligente.
3. Editor SQL.

## Modo 1 — Construtor visual (Fase 4)
Fluxo guiado por etapas, tudo preenchido pelo schema real:
1. **Fonte de dados** ativa com status real da conexão.
2. **Tabela**: autorizadas, com busca, nome amigável, nome técnico e descrição.
3. **Operação**, conforme os tipos: listar, contar, contar distintos, somar, média, mínimo, máximo, agrupar, comparar, pesquisar.
4. **Colunas**.
5. **Filtros**: construtor visual com os operadores do contrato e grupos AND/OR.
6. **Agrupamentos**: coluna, dia, semana, mês, trimestre, ano.
7. **Cálculos** estruturados (nunca expressão livre).
8. **Ordenação** por qualquer coluna autorizada.
9. **Relacionamentos**: mostrar de forma amigável como as tabelas se relacionam; INNER e LEFT; sem JOIN sem relacionamento válido.

Experiência: nomes amigáveis com técnicos em detalhe secundário, pré-visualização do SQL, botão copiar SQL, abrir no editor SQL, validação clara na hora (ex.: coluna de texto não pode ser somada), carregamento, estado vazio, estado de erro, avisos de custo e de fan-out. Permitir **salvar, duplicar, reabrir e compartilhar** consultas, respeitando permissões.

## Modo 2 — Busca inteligente com IA (Fase 5)
O usuário escreve em português e recebe respostas dos dados reais, sem conhecer SQL. Campo com orientação ("Digite o que deseja encontrar nos seus dados...") e **sugestões de perguntas baseadas no catálogo real**.

Fluxo:
1. O usuário escreve a pergunta.
2. A IA interpreta a intenção.
3. O sistema identifica a fonte ativa e consulta o catálogo dinâmico.
4. Identifica tabelas, colunas e relacionamentos **autorizados** (apenas esses vão para o prompt da IA).
5. A IA produz uma **especificação estruturada** (o mesmo contrato do construtor).
6. O backend valida a especificação e as permissões.
7. O compilador gera o SELECT e o mecanismo de execução aplica todos os controles.
8. O resultado é apresentado.

Regras:
- **A IA nunca executa SQL diretamente** e usa o mesmo compilador e mecanismo de segurança dos outros modos.
- A IA não pode inventar tabelas, colunas ou relacionamentos, ignorar permissões, gerar escrita, ignorar limites ou acessar outra fonte sem autorização.
- Tratar o conteúdo dos dados como não confiável (prompt injection); respeitar a política de privacidade do provedor de IA e mascarar dados sensíveis antes de enviar.
- Pergunta ambígua: pedir esclarecimento. Dados insuficientes ou informação inexistente: dizer claramente, sem inventar resultado.
- Exemplos de perguntas (busca por nome, contagens, somas, médias, máximos e mínimos, períodos, comparações, relacionamentos) servem só de demonstração; **não usar esses nomes como tabelas ou colunas fixas**.

Resposta apresentada: resposta objetiva, resultado real, quantidade de registros, fonte consultada, tempo de execução, SQL gerado em modo somente leitura, explicação resumida e filtros usados. Números só do banco, nunca ilustrativos.

## Modo 3 — Editor SQL (Fase 6)
Manter ou integrar o editor existente, sem duplicá-lo.
- Autocomplete de tabelas e colunas **autorizadas**, sugestões, formatação, exibição de erros, execução de SELECT, resultados, histórico, tempo de execução, exportação quando autorizada.
- **Segurança no backend:** bloquear INSERT, UPDATE, DELETE, DROP, ALTER, TRUNCATE, CREATE, GRANT, REVOKE, EXECUTE não autorizado, múltiplas instruções e qualquer operação que altere dados ou estrutura.
- Não confiar em expressão regular nem no frontend: usar **parser SQL adequado e validação de AST**, além de credenciais somente leitura e transação read-only.
- O SQL digitado também é validado contra o catálogo autorizado (tabelas e colunas permitidas).

## Resultados (Fase 7)
- **Tabela:** cabeçalho fixo, paginação, alinhamento numérico, formatação de datas e valores, busca nos resultados.
- **KPI** quando o resultado for um único valor (total, quantidade, média, percentual).
- **Gráficos** sugeridos automaticamente pelos tipos (série temporal, comparação por categoria, barras, linhas, dispersão), com opção de o usuário alterar.
- Exibir: tempo de execução, quantidade de registros, fonte, SQL gerado, filtros usados, data e hora.
- Exportação CSV, histórico, consultas salvas, auditoria e linhagem integrados.

## Testes obrigatórios
- **Busca por IA:** interpretação de perguntas, identificação de tabelas e colunas, conversão para especificação, tratamento de ambiguidade, recusa de informação inexistente, respeito a permissões, e ausência de SQL executado diretamente pela IA.
- **Editor:** tentativas de escrita, múltiplas instruções e tabelas não autorizadas são bloqueadas no backend.
- **Interface:** estados (carregando, vazio, erro, sem permissão), teclado, responsividade, dois temas; verificação visual no navegador quando a skill estiver disponível.
- **Regressão:** funcionalidades existentes e página de Consultas SQL atual continuam funcionando; saída real de `lint`, `test` e `build`.
