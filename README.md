# WhereismyDr.

A responsive doctor-discovery homepage prototype.

## Run locally

This is currently a framework-free frontend. You can preview it by opening `index.html` in a browser, or serve the folder with a local static server:

```bash
python -m http.server 8000
```

Then visit http://localhost:8000.

## Homepage features

- Responsive desktop and mobile layout.
- Search demo doctor cards by name, specialty, and location.
- Specialty shortcut filters.
- Sample doctor profile dialogs.
- Appointment request form UI with client-side validation.
- Mobile navigation menu.

## Important prototype notes

Doctor profiles, ratings, photos, availability, and locations are illustrative content. The appointment form does not transmit or store information and does not create a real booking. Do not enter real patient information in this prototype.

## Next development steps

1. Choose the production frontend/backend stack and database.
2. Add verified doctor, clinic, specialty, and location records.
3. Connect search and filters to an API.
4. Implement authentication and role-based access for patients, doctors, and administrators.
5. Build appointment slot availability, booking, cancellation, and notifications.
6. Add privacy, security, consent, and audit controls before handling patient data.
