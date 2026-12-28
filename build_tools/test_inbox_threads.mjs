// Inbox por assunto: agrupamento, leitura e arquivo das conversas.
import test from "node:test";
import assert from "node:assert/strict";
import { INBOX_AREAS, buildConversations, countUnread, describeMessage, parseBody, plainText } from "../script/ui/inboxThreads.js";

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
