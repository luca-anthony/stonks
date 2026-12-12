Bot status files don't live here on `main`. GitHub Actions saves them to the
`data` branch (`data/monthly.json`, `data/weekly.json`, `data/daily.json`) so
the main branch history stays clean. The website reads them from there.

When you run a bot on your own computer, its file is written into this folder
(and ignored by git).
