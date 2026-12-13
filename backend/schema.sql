CREATE TABLE IF NOT EXISTS users(
  id SERIAL PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('driver','dispatcher','officer','admin')),
  approved BOOLEAN NOT NULL DEFAULT false, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS signals(
  id SERIAL PRIMARY KEY, name TEXT NOT NULL, lat DOUBLE PRECISION NOT NULL, lng DOUBLE PRECISION NOT NULL,
  state TEXT NOT NULL DEFAULT 'normal' CHECK (state IN ('normal','green','red')));
CREATE TABLE IF NOT EXISTS trips(
  id SERIAL PRIMARY KEY, ambulance_id TEXT NOT NULL, pickup TEXT NOT NULL, hospital TEXT NOT NULL,
  priority TEXT NOT NULL CHECK (priority IN ('critical','urgent','stable')),
  status TEXT NOT NULL DEFAULT 'active', created_by INT REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS signal_log(
  id SERIAL PRIMARY KEY, signal_id INT REFERENCES signals(id), action TEXT NOT NULL,
  user_id INT REFERENCES users(id), created_at TIMESTAMPTZ NOT NULL DEFAULT now());
-- Sample placeholder signals, added only when the table is empty. Replace with real junction coordinates later.
INSERT INTO signals(name,lat,lng)
SELECT * FROM (VALUES
 ('Sample junction 1',13.0850,80.2101),('Sample junction 2',13.0780,80.2300),
 ('Sample junction 3',13.0700,80.2400),('Sample junction 4',13.0604,80.2521)) AS v(name,lat,lng)
WHERE NOT EXISTS (SELECT 1 FROM signals);
