CREATE TABLE commerce.outbox_delivery (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES commerce.outbox(id) ON DELETE CASCADE,
  target text NOT NULL CHECK (target IN ('notify','discovery')),
  application text NOT NULL CHECK (application IN ('marketplace','restaurant')),
  destination_key text NOT NULL,
  payload jsonb NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  available_at timestamptz NOT NULL DEFAULT now(),
  lease_token uuid,
  lease_until timestamptz,
  delivered_at timestamptz,
  UNIQUE(event_id,target,destination_key)
);
CREATE INDEX commerce_outbox_delivery_due_idx ON commerce.outbox_delivery(available_at,id) WHERE delivered_at IS NULL;
