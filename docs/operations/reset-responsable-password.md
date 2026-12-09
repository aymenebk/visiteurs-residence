# Setting or resetting the Responsable's password

The Responsable (supervisor) account has no « mot de passe oublié » screen and no reset over the
network (spec 004 Q3, research D-4). Its password is set **on the server**, with a command run by
the person who administers the server. The same command sets the **first** password at
installation.

What the command does:

- asks for the new password twice, without showing it on screen;
- refuses it unless it has 8 to 128 characters, with at least one letter and one digit (the rule
  of both apps);
- stores only its Argon2id hash;
- **ends every open Responsable session**: Gestion Visiteurs asks to sign in again on every phone;
- writes `system.supervisor_password_reset` to the audit log (no password, ever).

Guard accounts are not affected: the Responsable resets a guard's password from Gestion Visiteurs.

## When to use it

- **Installation**: after `db:migrate`, before handing the app over. Never run `db:seed` on the
  server: it creates demonstration accounts with known passwords (and refuses when
  `NODE_ENV=production`).
- **The Responsable forgot the password**, or it may be known by someone else: reset it, then give
  it to the Responsable in person, never by SMS or e-mail.

## Steps

1. Sign in to the server with your administrator account.
2. Open an **interactive** terminal in the backend container — with a terminal attached, so the
   password can be typed without being displayed:

   ```sh
   docker compose exec api npm run admin:reset-supervisor-password
   ```

   Do not add `-T`, do not pipe a password into the command and do not pass it as an argument:
   it would end up in the shell history or the process list. Without a terminal the command stops
   and changes nothing.

   Outside Docker (development machine), from the repository root:

   ```sh
   npm run admin:reset-supervisor-password -w backend
   ```

3. Type the new password, press Enter, type it again, press Enter.
4. Check the last line:

   | Message | Meaning |
   |---|---|
   | `Mot de passe du Responsable défini.` | First password set (installation). |
   | `Mot de passe du Responsable changé. Sessions fermées : N.` | Done; N phones were signed out. |
   | `Les deux saisies sont différentes. Rien n'a été modifié.` | Start again from step 2. |
   | `Mot de passe refusé : …` | The password breaks the rule; start again with a longer one. |

   Any other error (database unreachable, `DATABASE_URL` not set) changes nothing either.

5. Sign in to Gestion Visiteurs with the new password to check it.

## Checking afterwards

The reset is in the audit log, with actor `system`:

```sh
docker compose exec postgres psql -U visiteurs -d visiteurs -c \
  "SELECT occurred_at, details FROM audit_log
   WHERE action = 'system.supervisor_password_reset' ORDER BY id DESC LIMIT 5"
```

`details` gives `installation` (true for the first password) and `endedSessions`.

Spec 004 quickstart step 7 is this procedure, run on the server: old supervisor sessions end and
the audit row is there.
