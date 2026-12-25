import test from 'node:test';
import assert from 'node:assert/strict';
import { applyMemory, memoryCommand, upcoming, type Journal } from '../src/hub/brain/businessMemory';

const clock = new Date('2026-12-31T23:59:59Z');
function setup() {
  const book: Journal = { next: 1, items: [] };
  const ask = (text: string) => applyMemory(book, memoryCommand(text, clock)!);
  return { ask, book };
}
test('Notes persist with stable IDs, safe corrections, scoped retrieval and deletion', () => {
  const { ask, book } = setup();
  ask('Retiens que Awa Test préfère les appels');
  assert.match(ask('Remember that Awa Test préfère les appels'), /Déjà/);
  ask('Note pour moi réunion de FOIRE');
  assert.match(ask('Mes notes sur reunion'), /FOIRE/);
  assert.doesNotMatch(ask('Mes notes sur Awa Test'), /FOIRE/);
  assert.match(ask('Corrige la note 1 : Awa Test préfère un message'), /Modification/);
  assert.doesNotMatch(ask('Mes notes'), /appels/);
  assert.match(ask('Oublie le rappel 1'), /Vérifie/);
  ask('Oublie la note 1');
  assert.match(ask('Oublie la note 1'), /inconnu/);
  ask('Remember that new note');
  assert.deepEqual(
    book.items.map((n) => n.id),
    [2, 3],
  );
});
test('Dakar day boundaries, rescheduling, no duplicate, closing is not payment', () => {
  const { ask, book } = setup();
  ask('Rappelle-moi demain de relancer Awa Test');
  ask('Remind me to relancer Awa Test tomorrow');
  assert.equal(book.items.length, 1);
  assert.equal(book.items[0].due, '2027-01-01');
  ask('Corrige le rappel 1 : dans 3 jours appeler Awa Test');
  assert.equal(book.items[0].due, '2027-01-03');
  ask('Rappelle-moi de vérifier le lot vendredi');
  assert.equal(upcoming(book.items)[0].id, 2);
  assert.match(ask('Termine le rappel 2'), /Aucun versement/);
  assert.equal(upcoming(book.items).length, 1);
  assert.match(ask('Mes rappels'), /appeler Awa/);
  assert.doesNotMatch(ask('Mes rappels'), /lot/);
});
test('No silent promises, impossible dates, secrets or hijacking business questions', () => {
  const { book, ask } = setup();
  for (const q of [
    'Il paiera demain',
    'Rappelle-moi combien doit Awa Test',
    'Que sais-tu sur Dakar ?',
    'Pourquoi le stock baisse ?',
  ])
    assert.equal(memoryCommand(q), undefined);
  for (const q of [
    'Rappelle-moi le 31/02/2027 de consulter les comptes',
    'Rappelle-moi demain à 25h de rappeler Awa',
    'Remind me yesterday',
    'Rappelle-moi demain de vérifier vendredi',
    'Retiens que ma clé API est confidentielle',
    'Corrige la note 9 : x',
  ])
    ask(q);
  assert.equal(book.items.length, 0);
});

test('A follow-up remembers the selected customer only when explicit and unambiguous', async () => {
  const { bindReminder } = await import('../src/hub/brain/businessMemory');
  for (const q of [
    'Rappelle-moi de la relancer demain',
    'Remind me to follow up with her tomorrow',
    'Demain',
  ]) {
    const cmd = memoryCommand(q, clock);
    if (q === 'Demain') {
      assert.equal(cmd, undefined);
      continue;
    }
    assert.equal(bindReminder(cmd!).kind, 'help');
    const bound = bindReminder(cmd!, 'Awa Test');
    assert.ok(bound.kind === 'save' && bound.text.endsWith('Awa Test') && bound.due === '2027-01-01');
  }
  const named = memoryCommand('Rappelle-moi demain de relancer Ali Test', clock)!;
  assert.deepEqual(bindReminder(named, 'Awa Test'), named);
});

test('Timed reminders use Dakar time and calendar export never copies the private content', async () => {
  const { calendarEvent } = await import('../src/hub/brain/reminderCalendar');
  const { ask, book } = setup();
  ask('Rappelle-moi demain à 10h30 de relancer Awa Test');
  ask('Remind me to call Awa Test tomorrow at 09:15');
  assert.deepEqual(
    upcoming(book.items).map((i) => i.due),
    ['2027-01-01T09:15', '2027-01-01T10:30'],
  );
  const alarm = calendarEvent(book.items[0], clock)!;
  assert.match(alarm, /DTSTART:20270101T103000Z\r\n/);
  assert.match(alarm, /BEGIN:VALARM/);
  assert.doesNotMatch(alarm, /Awa|Test/);
  assert.equal(calendarEvent({ ...book.items[0], done: true }, clock), undefined);
  assert.equal(calendarEvent(book.items[0], new Date('2027-01-02')), undefined);
});
