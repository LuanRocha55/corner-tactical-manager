// Inbox por assunto: agrupamento, leitura e arquivo das conversas.
import test from "node:test";
import assert from "node:assert/strict";
import { transferWindowCloseDate } from "../script/core/appUtils.js";
import { writeFanLetter } from "../script/core/fanLetters.js";
import { INJURIES, describeInjury, drawInjury } from "../script/core/injuries.js";
import { setCareerSeed } from "../script/core/rng.js";
import { INBOX_AREAS, buildConversations, closingSheet, countUnread, describeMessage, headline, parseBody, plainText, refusedOffers } from "../script/ui/inboxThreads.js";

let clock = 0;
const msg = (id, savedDate, extra = {}) => ({ id, savedDate, title: id, desc: "", timestamp: ++clock, ...extra });

test("Inbox: assuntos do mesmo setor viram uma conversa, com a mais nova na frente", () => {
  const list = buildConversations([
    msg("dm-injury-2026-01-05-Paulinho", "05/01/2026", { title: "Lesão" }),
    msg("fitness-alert-1-2", "08/01/2026", { title: "Desgaste" }),
    msg("finance-monthly-2026-01-01", "01/01/2026"),
  ]);
  assert.deepEqual(list.map((c) => c.key), ["medico", "financeiro"]);
  assert.equal(list[0].title, "Desgaste");
  assert.deepEqual(list[0].updates.map((u) => u.msg.title), ["Desgaste", "Lesão"]);
});

test("Inbox: aviso igual regravado todo dia é uma atualização só, com a data do primeiro", () => {
  const list = buildConversations(["01/01/2026", "02/01/2026", "03/01/2026"].map((d) => msg("market-window-open", d, { title: "Janela" })));
  assert.equal(list.length, 1);
  assert.equal(list[0].updates.length, 1);
  assert.equal(list[0].date, "2026-01-01");
});

test("Inbox: a janela seguinte é uma atualização nova da mesma conversa", () => {
  const [conv] = buildConversations(["31/01/2026", "01/07/2026"].map((d) => msg("market-window-open", d, { title: "Janela" })));
  assert.deepEqual(conv.updates.map((u) => u.date), ["2026-07-01", "2026-01-31"]);
});

test("Inbox: um relatório por jogo, e a mesma rodada de outra temporada não se mistura", () => {
  const list = buildConversations(["08/01/2026", "09/01/2026", "10/01/2027"].map((d) => msg("next-match-2", d, { title: "Rodada 2: Vitória" })));
  assert.deepEqual(list.map((c) => [c.date, c.updates.length]), [["2027-01-10", 1], ["2026-01-08", 1]]);
  assert.notEqual(list[0].key, list[1].key);
});

test("Inbox: os dois destaques viram um, e cada proposta e jogo continua separado", () => {
  const keys = (ids) => new Set(ids.map((id) => describeMessage({ id, title: id }).key)).size;
  assert.equal(keys(["performance-top", "star-10"]), 1);
  assert.equal(keys(["prop-1", "prop-2"]), 2);
  assert.equal(keys(["postmatch-1-league", "postmatch-2-league"]), 2);
});

test("Inbox: decisão vem da Presidência, e id desconhecido não some", () => {
  assert.equal(describeMessage({ id: "evento-mes-2026-01-0" }).sender, "Presidência");
  const other = describeMessage({ id: "algo-novo", category: "finance" });
  assert.equal(other.key, "algo-novo");
  assert.equal(other.area, "finance");
  for (const id of ["prop-1", "dm-fit-x", "nat-offer-BRA-2026-01-01", "contracts-alert-x", "x"]) assert.ok(INBOX_AREAS[describeMessage({ id }).area], id);
});

test("Inbox: conversa arquivada volta à entrada quando chega atualização", () => {
  const old = msg("dm-injury-a", "05/01/2026");
  const archivedIds = new Set(["dm-injury-a"]);
  assert.equal(buildConversations([old], { archivedIds })[0].archived, true);
  const [conv] = buildConversations([old, msg("dm-injury-b", "09/01/2026")], { archivedIds });
  assert.equal(conv.archived, false);
  assert.equal(conv.unread, true);
});

test("Inbox: o contador conta conversas não lidas, sem as arquivadas", () => {
  const messages = [msg("dm-injury-a", "05/01/2026"), msg("dm-injury-b", "06/01/2026"), msg("finance-monthly-x", "01/01/2026"), msg("contracts-alert-x", "01/01/2026")];
  const count = (o) => countUnread(buildConversations(messages, o));
  assert.equal(count({}), 3);
  assert.equal(count({ readIds: new Set(["dm-injury-a"]) }), 3);
  assert.equal(count({ readIds: new Set(["dm-injury-a", "dm-injury-b"]), archivedIds: new Set(["contracts-alert-x"]) }), 1);
});

test("Inbox: corpo da mensagem vira linhas e pares sem HTML", () => {
  assert.equal(plainText("A &amp; B <b>x</b>"), "A & B x");
  assert.deepEqual(parseBody("Resumo:<br><br><strong>Placar:</strong> A 1 x 0 B<br>• <strong>João</strong>: 2 jogos<ul><li>Ana</li></ul>"), [
    { text: "Resumo:" },
    { label: "Placar", text: "A 1 x 0 B" },
    { item: true, text: "João: 2 jogos" },
    { item: true, text: "Ana" },
  ]);
});

test("Inbox: título conta a notícia, com o dado novo e com o texto de save antigo", () => {
  const old = { id: "dm-injury-x", title: "Boletim Médico: 1 Lesão(ões)", desc: "Paulinho (2 jogo(s))" };
  assert.equal(headline(old).title, "Paulinho fora por 2 jogos");
  assert.deepEqual(headline({ ...old, injured: [{ name: "Paulinho", games: 1, part: "coxa", side: "d" }] }), { title: "Paulinho fora por 1 jogo", preview: "Lesão muscular, coxa direita" });
  assert.equal(headline({ id: "finance-monthly-x", title: "Fechamento Mensal: -€2,6M", desc: "" }, "2026-01-03").title, "Dezembro fechou em −€2,6M");
  assert.equal(headline({ id: "postmatch-1-league", title: "Empate: Vasco 1 x 1 Coritiba", desc: "Liga Nacional • MVP: Brenner (7,3)" }).preview, "Liga Nacional · MVP Brenner 7,3");
  assert.equal(headline({ id: "contracts-expired-x", title: "Fim de Contrato (2)", desc: "" }).title, "2 contratos encerrados");
  assert.equal(headline({ id: "qualquer", title: "Título", desc: "Resumo" }).title, "Título");
});

test("Inbox: a última semana da janela entra na mesma conversa", () => {
  const list = buildConversations([msg("market-window-open", "23/01/2026", { title: "a" }), msg("market-window-closing-2026-01-31", "24/01/2026", { title: "b" }), msg("market-window-closing-2026-01-31", "28/01/2026", { title: "b" })]);
  assert.deepEqual(list.map((c) => [c.key, c.updates.length]), [["janela", 2]]);
  assert.deepEqual(["2026-01-05", "2026-02-10", "2026-03-01"].map((d) => transferWindowCloseDate(d, "br")), ["2026-02-28", "2026-02-28", null]);
  assert.deepEqual(["2026-07-05", "2027-01-31"].map((d) => transferWindowCloseDate(d, "eu")), ["2026-08-31", "2027-01-31"]);
});

test("Inbox: aviso de prazo vencido fica na conversa da decisão", () => {
  const [conv] = buildConversations([msg("evento-mes-2026-01-0", "05/01/2026"), msg("evento-mes-2026-01-0-auto", "02/04/2026")]);
  assert.deepEqual([conv.key, conv.updates.length], ["evento-mes-2026-01-0", 2]);
});

test("Inbox: planilha do mês soma patrocínio, bilheteria, folha e o resto", () => {
  const tx = (type, category, amount, date) => ({ type, category, amount, date });
  const list = [
    tx("revenue", "sponsor", 12, "02/12/2025"), tx("expense", "wages", 9, "02/12/2025"),
    tx("revenue", "matchday", 2, "20/12/2025"), tx("expense", "transfers", 1, "21/12/2025"),
    tx("revenue", "sponsor", 12, "03/01/2026"), tx("expense", "wages", 10, "03/01/2026"), tx("revenue", "matchday", 5, "03/01/2026"),
  ];
  const { current, previous } = closingSheet(list, "2026-01-03");
  assert.deepEqual(current, { month: "2025-12", sponsor: 12, gate: 2, wages: -10, other: -1, result: 3 });
  assert.deepEqual([previous.month, previous.result], ["2025-11", 3]);
  assert.equal(closingSheet(list, "2026-01-04"), null);
  assert.equal(closingSheet(undefined, "2026-01-03"), null);
});

test("Lesão: parte do corpo sai da semente, e save antigo sem ela não quebra", () => {
  setCareerSeed(424242);
  const draw = (id) => drawInjury("2026-01-08", id);
  assert.deepEqual(draw(7), draw(7));
  const parts = new Set(Array.from({ length: 200 }, (_, i) => draw(i).part));
  assert.deepEqual([...parts].sort(), Object.keys(INJURIES).sort());
  assert.equal(describeInjury({ part: "joelho", side: "e" }).text, "entorse, joelho esquerdo");
  assert.equal(describeInjury(undefined), null);
  assert.equal(describeInjury({ part: "constructor" }), null);
});

test("Carta da torcida: só com mudança de 3 ou mais, e no máximo uma por semana", () => {
  setCareerSeed(424242);
  const coach = { teamName: "Vasco da Gama", crowdConfidence: 53 };
  const write = (date, change, extra) => writeFanLetter(coach, { date, opponent: "A & B", isHome: true, userScore: change > 0 ? 4 : 0, oppScore: change > 0 ? 0 : 3, change, ...extra });
  assert.equal(write("2026-01-10", 2), null);
  assert.equal(coach.lastFanLetterDate, undefined);
  const first = write("2026-01-10", 3, { nextGame: { opponent: "Vitória", isHome: false } });
  assert.match(first.longDesc, /A &amp; B/);
  assert.match(first.longDesc, /contra Vitória, fora de casa/);
  assert.equal(first.desc, "Querem vitória fora de casa contra Vitória");
  assert.equal(write("2026-01-16", -3), null);
  coach.crowdConfidence = 20;
  const second = write("2026-01-17", -3);
  assert.match(second.title, /derrota por 3 x 0/);
  assert.match(second.longDesc, /paciência/);
  const [conv] = buildConversations([first, second]);
  assert.deepEqual([conv.key, conv.area, conv.sender, conv.updates.length], ["torcida", "fans", "Torcida Unida Vasco da Gama", 2]);
});

test("Inbox: mensagens da mesma negociação ficam numa conversa, e recusas saem por clube", () => {
  const deal = (id, date, dealId) => ({ ...msg(id, date), dealId });
  const convs = buildConversations([deal("deal-v1-a-1", "05/01/2026", "v1"), deal("deal-v1-b-2", "06/01/2026", "v1"), deal("deal-c2-a-1", "06/01/2026", "c2")]);
  assert.deepEqual(convs.map((c) => [c.key, c.updates.length]).sort(), [["negociacao:c2", 1], ["negociacao:v1", 2]]);
  const coach = { dealDesk: { refused: [{ club: "Grêmio", value: 1 }, { club: "Santos", value: 2 }, { club: "Gremio", value: 3 }] } };
  assert.deepEqual(refusedOffers(coach, "Grêmio").map((r) => r.value), [3, 1]);
  assert.deepEqual(refusedOffers({}, "Grêmio"), []);
});
