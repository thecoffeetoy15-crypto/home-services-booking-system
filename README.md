# HomeEase — Web-Based Home Services Booking and Management System

A starter implementation based on the supplied CHMSU midterm project document.

## Stack
- Frontend: HTML, CSS, vanilla JavaScript
- Backend: Supabase Auth + PostgreSQL + Postgres RPC
- Security: Row Level Security (RLS)
- Hosting: any static host (Netlify, Vercel, GitHub Pages) or local Live Server

No service-role key is used in the browser. Only the Supabase project URL and anon/public key belong in `js/config.js`.

## Included modules
### Customer
- Registration and login
- Browse home service catalog
- Select a service provider, date, time and address
- Submit a booking request
- View booking status and history
- View payment records
- Submit feedback after completion

### Service provider
- View assigned bookings
- Confirm, start and complete assigned services
- Update availability (admin can manage provider availability)

### Administrator
- View dashboard and booking summaries
- Manage service catalog (add, edit, activate/deactivate)
- View customers and providers
- Review bookings and update status
- Record payments and receipts
- View simple system reports and print them

## Setup (Supabase)
1. Create a Supabase project at https://supabase.com/.
2. Open **SQL Editor** in the Supabase dashboard.
3. Paste and run all of `supabase/schema.sql`.
4. Open **Project Settings → API**. Copy the Project URL and anon/public key.
5. Paste both values into `js/config.js`. Do not use the `service_role` key.
6. In **Authentication → URL Configuration**, add your local URL (for example `http://127.0.0.1:5500`) to Site URL / Redirect URLs as appropriate.
7. Run the project using VS Code Live Server or another local static server. Do not open `index.html` as a `file://` URL.

## Create the first administrator
1. Register an account using the website.
2. Confirm your email if email confirmation is enabled.
3. In Supabase SQL Editor, run (replace the email):
   ```sql
   update public.profiles set role='admin' where email='admin@example.com';
   ```
4. Sign out and sign in again so the app loads the updated role.

## Create a service provider
1. Register a normal account through the website using the provider's email.
2. In SQL Editor, assign the provider role and create the provider profile:
   ```sql
   update public.profiles
   set role='provider'
   where email='provider@example.com';

   insert into public.service_providers(user_id, specialization)
   select id, 'Plumbing and repairs'
   from public.profiles
   where email='provider@example.com';
   ```
3. Sign in using the provider account. It will see its assigned bookings.

## Important implementation notes
- The SQL RPC `create_booking` verifies the signed-in customer, active service and available provider, and prevents two active bookings for the same provider at the exact same date/time.
- The current schedule conflict check treats a booking as a single time slot. If your panel expects service durations or overlapping time ranges, add a duration field and overlap validation.
- Payments are **recorded by the administrator**. This project does not collect money online and does not integrate GCash, cards, or a payment gateway, matching the project limitation.
- GPS navigation and route optimization are not included, matching the project scope.
- The database uses UUID auth IDs rather than integer customer/provider IDs. This is the recommended way to connect Supabase Auth to profile records.
- Before public deployment, review RLS policies and add stronger admin-only audit logging, rate limiting and email notifications.
- The starter interface is designed to demonstrate the core workflow. It is not a substitute for a full production security audit.

## Folder structure
```
home-services-booking-system/
├── index.html
├── css/styles.css
├── js/config.js
├── js/app.js
├── supabase/schema.sql
└── README.md
```

## Troubleshooting
- **Profile is not ready:** make sure the SQL script ran successfully and the account was registered after the trigger was created. For an account created earlier, create its profile manually in SQL Editor.
- **No providers available:** create at least one provider account and `service_providers` record using the steps above.
- **Permission denied / RLS error:** verify the role in `public.profiles`; sign out and sign back in after changing a role.
- **Email confirmation:** if Supabase email confirmation is enabled, confirm the email before logging in.
