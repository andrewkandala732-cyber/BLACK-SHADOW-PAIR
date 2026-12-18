# Pairing portal retired

This standalone portal has been retired. It depended on a Supabase queue and could not generate
WhatsApp pairing codes by itself.

The pairing page now runs inside the persistent BLACK SHADOW bot service, so the browser request and
the Baileys WhatsApp connection use one process. Deploy the main bot repository instead:

https://github.com/andrewkandala732-cyber/BLACK-SHADOW-

On Railway, deploy the repository root, enable public networking, and open the generated domain.
Keep one replica and attach persistent storage at `/app/session`. Do not deploy this repository or
set up Supabase for pairing.

WhatsApp credentials are kept in the bot's private persistent storage. They are not exported as
Base64 because Base64 is reversible and the credentials grant access to the linked account.
