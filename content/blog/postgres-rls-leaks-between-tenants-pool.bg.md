Row level security в PostgreSQL при multi-tenant приложение обикновено работи така: политика сравнява `tenant_id` на всеки ред с настройка на сесията, например `app.current_tenant`, а приложението задава стойността при всяка заявка. Всички тестове с един потребител минават. После, при паралелно натоварване, няколко заявки виждат редовете на друг клиент. Политиката е наред. Течът идва от начина, по който настройката пътува през connection pool-а, а решението е клиентът (tenant) да важи само за транзакцията, връзките да се чистят при връщане и при липса на стойност да не се вижда нищо.

## Защо row level security в PostgreSQL изтича при споделен pool

Типична настройка, описана във [въпрос в Stack Overflow](https://stackoverflow.com/questions/80003232/postgres-row-level-security-leaks-across-tenants-when-using-a-pooled-connection) с много точни отговори:

```sql
CREATE POLICY tenant_isolation ON risks
  USING (tenant_id = current_setting('app.current_tenant')::uuid);
```

```js
const client = await pool.connect();
try {
  await client.query("SELECT set_config('app.current_tenant', $1, false)", [tenantId]);
  return (await client.query('SELECT * FROM risks')).rows;
} finally {
  client.release();
}
```

Ключовият факт: връзката към PostgreSQL е **сесия**, а сесията има памет. `set_config(..., false)` (както и обикновеният `SET`) важи до края на сесията. Pool-ът никога не прекратява сесията, когато освободите клиента. Той дава същата сесия, още носеща последния tenant, на следващия.

Изолацията държи само ако всяка заявка към защитена таблица минава през връзка, чийто tenant е зададен в същата заявка към приложението. Нарушете това веднъж и заявката работи от чуждо име. Обичайните места, където се крие това „веднъж“:

- `pool.query()` вместо `client.query()`: всяко извикване може да попадне в друга сесия с друг tenant;
- `SET LOCAL` извън транзакция: PostgreSQL предупреждава и не прави нищо;
- код, който изобщо не задава tenant и тихо наследява предишния;
- втори pool отдолу (PgBouncer в transaction режим), който сменя backend връзката по средата на заявката;
- стойност по подразбиране за `app.current_tenant`, зададена с `ALTER ROLE` или `ALTER DATABASE`, която се връща след всяко нулиране.

Урокът е общ: pool-ът ви дава изключителен достъп до връзка, а не чиста връзка.

![Абстрактна изометрична илюстрация на капсула с token на клиента през сегмент от тръба, който се изчиства след нея, както SET LOCAL важи само за транзакцията](/images/blog/postgres-rls-leaks-between-tenants-pool/mid.webp)

## Решението на три нива

**1. Tenant-ът важи само за транзакцията.** С `true` като трети аргумент `set_config` се държи като `SET LOCAL`: стойността изчезва при `COMMIT` или `ROLLBACK`. Скрийте това зад една помощна функция, за да не може никой да стигне директно до pool-а:

```js
export async function withTenant(tenantId, fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_tenant', $1, true)", [tenantId]);
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
```

Явната транзакция също така държи всички заявки на един backend, когато PgBouncer е в transaction режим.

**2. Чистене при връщане.** За да хванете остатъци от по-стар код, чистете всяка връзка, когато се връща:

```js
pool.on('release', (err, client) => {
  if (!err) client.query('ROLLBACK; RESET ALL; UNLISTEN *; SELECT pg_advisory_unlock_all();')
    .catch(() => client.release(true));
});
```

`DISCARD ALL` също работи, но изхвърля кешираните планове и не може да се пусне в транзакционен блок.

**3. Затворено по подразбиране.** Ползвайте `current_setting('app.current_tenant', true)`: липсваща стойност връща `NULL` и политиката не показва нищо. Никога не давайте стойност по подразбиране на настройката. Свързвайте се с роля, която не е собственик на таблицата, или добавете `ALTER TABLE risks FORCE ROW LEVEL SECURITY`: иначе собствениците и superuser-ите заобикалят RLS.

| Проверка | Как | Минава, ако |
|---|---|---|
| Tenant-ът е за транзакцията | търсене за `set_config(` и `SET app.` | трети аргумент `true`, вътре в `BEGIN` |
| Няма директни заявки през pool-а | търсене за `pool.query(` | няма в кода с tenant таблици |
| Затворено по подразбиране | `SELECT * FROM risks` без tenant | 0 реда |
| Ролята не заобикаля RLS | `\du` и собственикът на таблицата | не е собственик, не е superuser или има `FORCE` |
| Тест с паралелни заявки | заявки за 2+ клиента едновременно | нито един чужд ред |

## Какво да направите утре

1. Претърсете кода за `set_config`, `SET app.` и `pool.query(` там, където се пипат таблици с клиенти.
2. Въведете една помощна функция `withTenant` и пуснете през нея всички такива заявки.
3. Добавете чистенето при `release` и махнете стойността по подразбиране на настройката.
4. Проверете ролята на приложението: да не е собственик и superuser, или да има `FORCE ROW LEVEL SECURITY`.
5. Напишете тест, който пуска заявки за двама клиенти паралелно и проверява, че нито един ред не минава от единия към другия.

Свързано: [транзакции с node-postgres и pool-а](/bg/blog/node-postgres-pool-begin-transaction-race) и [изчерпан node-postgres pool](/bg/blog/node-postgres-connection-pool-exhaustion). Ако проектирате multi-tenant схема и искате преглед, вижте услугата ни [архитектура на бази данни с PostgreSQL](/bg/pricing/databases). Официална документация: [политики за row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) и [SET](https://www.postgresql.org/docs/current/sql-set.html). Диагнозата дължим на отговорилите в Stack Overflow (Zegarek, Laurenz Albe, Franck Pachot).

## Въпроси и отговори

### Чупи ли PgBouncer в transaction режим RLS?

Само ако заявките с tenant минават извън една явна транзакция. В transaction режим всяка заявка може да отиде на различен backend. Дръжте настройката и заявките в един `BEGIN … COMMIT`.

### Защо не `SET app.current_tenant = $1`?

`SET` не приема параметри, затова драйверът връща синтактична грешка. Ползвайте `SELECT set_config('app.current_tenant', $1, true)` и никога не слепвайте tenant-а в SQL низ.

### По-сигурно ли е отделна база за всеки клиент?

Изолацията е по-силна, но връзките, миграциите и бекъпите се умножават. При много малки клиенти RLS с трите нива по-горе е по-практичният избор.
