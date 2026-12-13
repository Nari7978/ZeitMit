-- A reminder shortly before an in-person meet-up: the customer to show their meet code, the companion to ask for it
-- (the payment is released with it). Set once the reminder has gone out, so it goes out once.
ALTER TABLE bookings ADD COLUMN reminded_at INTEGER;
CREATE INDEX bookings_to_remind ON bookings (starts_at) WHERE status = 'confirmed' AND reminded_at IS NULL;
