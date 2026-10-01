-- =====================================================
-- 0001 — Identidade do painel: usuários, sessões, auditoria, allowlist, rate limit
--
-- Uma sessão no Cuscuz é, por transitividade, sessão nos três SaaS. Por isso
-- este modelo é mais rígido que o dos produtos, que usam JWT de 30 dias sem
-- revogação, sem MFA e com rate limit em memória.
-- =====================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------- Usuários do painel ----------

DO $$ BEGIN
  CREATE TYPE cuscuz_role AS ENUM ('owner', 'staff', 'analyst', 'readonly');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS cuscuz_users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  full_name     text,
  password_hash text NOT NULL,
  role          cuscuz_role NOT NULL DEFAULT 'readonly',
  is_active     boolean NOT NULL DEFAULT true,

  -- MFA. `totp_secret_enc` é cifrado com a mesma AEAD do cofre de credenciais
  -- (lib/vault/aead.ts), com AAD montado a partir do id do usuário.
  totp_secret_enc  bytea,
  totp_enabled_at  timestamptz,
  -- Hashes bcrypt dos códigos de recuperação. Cada um serve uma vez só:
  -- o elemento usado é removido do array.
  recovery_code_hashes text[] NOT NULL DEFAULT '{}',
  -- Guarda o último contador TOTP aceito. Sem isto, o mesmo código de 6
  -- dígitos vale durante toda a janela de validade e pode ser replayed por
  -- quem o viu de relance.
  totp_last_counter bigint,

  last_login_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_cuscuz_users_email
  ON cuscuz_users (lower(email));

COMMENT ON TABLE cuscuz_users IS
  'Operadores da agência. Não há auto-cadastro nem rota /register: o primeiro dono entra por scripts/seed-owner.ts e os demais por convite.';

-- ---------- Sessões ----------

CREATE TABLE IF NOT EXISTS cuscuz_sessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES cuscuz_users(id) ON DELETE CASCADE,
  issued_at       timestamptz NOT NULL DEFAULT now(),
  last_seen_at    timestamptz NOT NULL DEFAULT now(),
  -- Teto absoluto: nunca é estendido, por mais ativa que a sessão esteja.
  absolute_expiry timestamptz NOT NULL,
  revoked_at      timestamptz,
  revoked_reason  text,
  ip              inet,
  user_agent_hash text,
  -- false = pré-sessão, autoriza exatamente uma rota: POST /api/auth/mfa/verify.
  mfa_satisfied   boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_cuscuz_sessions_user
  ON cuscuz_sessions (user_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS idx_cuscuz_sessions_live
  ON cuscuz_sessions (absolute_expiry) WHERE revoked_at IS NULL;

COMMENT ON TABLE cuscuz_sessions IS
  'O JWT carrega `sid` e toda requisição confere esta linha. Custa uma query por request e compra revogação imediata — que os produtos não têm.';

-- ---------- Auditoria (append-only) ----------

CREATE TABLE IF NOT EXISTS cuscuz_audit_log (
  id            bigserial PRIMARY KEY,
  at            timestamptz NOT NULL DEFAULT now(),
  actor_id      uuid REFERENCES cuscuz_users(id) ON DELETE SET NULL,
  -- Desnormalizado de propósito: a linha tem que continuar legível depois que
  -- o usuário for removido.
  actor_email   text NOT NULL,
  actor_ip      inet,
  session_id    uuid,
  action        text NOT NULL,          -- 'credential.rotate', 'customer.set_active', ...
  product_slug  text,
  target_kind   text,
  target_id     text,
  before_json   jsonb,
  after_json    jsonb,
  outcome       text NOT NULL DEFAULT 'pending'
                CHECK (outcome IN ('pending', 'ok', 'denied', 'error')),
  error         text,
  request_id    text NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_audit_at       ON cuscuz_audit_log (at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_product  ON cuscuz_audit_log (product_slug, at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_target   ON cuscuz_audit_log (target_id);
CREATE INDEX IF NOT EXISTS idx_audit_actor    ON cuscuz_audit_log (actor_id, at DESC);
-- Linha 'pending' velha = a aplicação morreu no meio de uma ação. É sinal, não lixo.
CREATE INDEX IF NOT EXISTS idx_audit_pending
  ON cuscuz_audit_log (at) WHERE outcome = 'pending';

COMMENT ON TABLE cuscuz_audit_log IS
  'Append-only. Nenhum dos três SaaS tem log administrativo; o painel que guarda as chaves de todos eles não pode repetir isso.';

/**
 * Fecha uma linha de auditoria.
 *
 * A aplicação escreve a linha como 'pending' ANTES de agir e a fecha depois.
 * Como o papel da aplicação não tem UPDATE na tabela (ver os REVOKE abaixo),
 * este é o único caminho — e ele só permite 'pending' → 'ok'|'denied'|'error',
 * nunca reescrever uma linha já fechada nem mexer no que foi feito.
 */
CREATE OR REPLACE FUNCTION cuscuz_audit_finish(
  p_id         bigint,
  p_outcome    text,
  p_error      text  DEFAULT NULL,
  p_after_json jsonb DEFAULT NULL
) RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_outcome NOT IN ('ok', 'denied', 'error') THEN
    RAISE EXCEPTION 'outcome inválido: %', p_outcome;
  END IF;

  UPDATE cuscuz_audit_log
     SET outcome    = p_outcome,
         error      = p_error,
         after_json = COALESCE(p_after_json, after_json)
   WHERE id = p_id AND outcome = 'pending';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'linha de auditoria % inexistente ou já fechada', p_id;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION cuscuz_audit_finish(bigint, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION cuscuz_audit_finish(bigint, text, text, jsonb) TO service_role;

-- ---------- Allowlist de IP ----------

CREATE TABLE IF NOT EXISTS cuscuz_ip_allowlist (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cidr       inet NOT NULL,
  label      text NOT NULL,
  -- 'write' cobre só as rotas que mutam e as de credencial; 'all' cobre tudo.
  -- O login NUNCA é coberto: allowlist no login tranca o dono fora pela rede
  -- móvel exatamente quando ele precisa do painel, e a recuperação (SSH na
  -- VPS, editar o banco) é mais perigosa que o ataque que isso evitaria.
  applies_to text NOT NULL DEFAULT 'write' CHECK (applies_to IN ('write', 'all')),
  created_by uuid REFERENCES cuscuz_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_ip_allowlist_live
  -- Sem predicado parcial: now() não é IMMUTABLE e o Postgres recusa o índice.
  ON cuscuz_ip_allowlist (applies_to, expires_at);

-- ---------- Rate limit (Postgres, sem Redis) ----------

CREATE TABLE IF NOT EXISTS rate_limit_buckets (
  key          text NOT NULL,
  bucket_start timestamptz NOT NULL,
  hits         integer NOT NULL DEFAULT 0,
  PRIMARY KEY (key, bucket_start)
);

CREATE INDEX IF NOT EXISTS idx_rate_limit_buckets_cleanup
  ON rate_limit_buckets (bucket_start);

/**
 * Janela deslizante aproximada — portado do ZapFlows (0003), que já é a
 * versão correta deste problema na casa. ZapTurboMax e GLeads usam contador
 * em memória, que não funciona com mais de um container (e o ZTM roda dois).
 *
 * Guardar um registro por tentativa daria precisão exata e um custo de escrita
 * que não se justifica. Em vez disso há dois contadores — a janela atual e a
 * anterior — e a anterior entra com peso proporcional ao quanto dela ainda
 * está dentro da janela móvel. Isso elimina o furo da janela fixa, em que 2x o
 * limite passa na virada do minuto.
 *
 * Incrementa mesmo quando nega: tentativa bloqueada também é tentativa, e sem
 * contá-la um atacante ganha uma rajada livre a cada virada de bucket.
 */
CREATE OR REPLACE FUNCTION check_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer,
  -- false apenas consulta. O login usa isso: o contador por conta só anda
  -- quando a tentativa falha, senão quem souber o e-mail de alguém tranca a
  -- conta de fora só repetindo requests.
  p_increment boolean DEFAULT true
)
RETURNS TABLE (allowed boolean, used integer, reset_at timestamptz)
LANGUAGE plpgsql
AS $$
DECLARE
  v_now           timestamptz := clock_timestamp();
  v_epoch         bigint      := floor(extract(epoch from v_now))::bigint;
  v_bucket_start  timestamptz := to_timestamp((v_epoch / p_window_seconds) * p_window_seconds);
  v_prev_start    timestamptz := v_bucket_start - make_interval(secs => p_window_seconds);
  v_elapsed       numeric;
  v_prev_hits     integer     := 0;
  v_curr_hits     integer     := 0;
  v_estimated     numeric;
BEGIN
  IF p_increment THEN
    INSERT INTO rate_limit_buckets (key, bucket_start, hits)
    VALUES (p_key, v_bucket_start, 1)
    ON CONFLICT (key, bucket_start) DO UPDATE SET hits = rate_limit_buckets.hits + 1
    RETURNING hits INTO v_curr_hits;
  ELSE
    SELECT hits INTO v_curr_hits
    FROM rate_limit_buckets
    WHERE key = p_key AND bucket_start = v_bucket_start;
    v_curr_hits := COALESCE(v_curr_hits, 0);
  END IF;

  SELECT hits INTO v_prev_hits
  FROM rate_limit_buckets
  WHERE key = p_key AND bucket_start = v_prev_start;

  v_prev_hits := COALESCE(v_prev_hits, 0);
  v_elapsed := extract(epoch from v_now) - extract(epoch from v_bucket_start);
  v_estimated := v_prev_hits * ((p_window_seconds - v_elapsed) / p_window_seconds) + v_curr_hits;

  -- Faxina oportunista: ~1% das chamadas apaga buckets velhos. Um cron para
  -- isso seria mais uma peça para manter de pé sem ganho real.
  IF random() < 0.01 THEN
    DELETE FROM rate_limit_buckets
    WHERE bucket_start < v_now - make_interval(secs => p_window_seconds * 4);
  END IF;

  RETURN QUERY SELECT
    v_estimated <= p_limit,
    ceil(v_estimated)::integer,
    v_bucket_start + make_interval(secs => p_window_seconds);
END;
$$;

-- ---------- RLS ----------

ALTER TABLE cuscuz_users        ENABLE ROW LEVEL SECURITY;
ALTER TABLE cuscuz_sessions     ENABLE ROW LEVEL SECURITY;
ALTER TABLE cuscuz_audit_log    ENABLE ROW LEVEL SECURITY;
ALTER TABLE cuscuz_ip_allowlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE rate_limit_buckets  ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['cuscuz_users','cuscuz_sessions','cuscuz_ip_allowlist','rate_limit_buckets']
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I_service ON %I', t, t);
    EXECUTE format(
      'CREATE POLICY %I_service ON %I FOR ALL TO service_role USING (true) WITH CHECK (true)', t, t);
  END LOOP;
END $$;

-- A auditoria é append-only mesmo para a service role: INSERT e SELECT, nunca
-- UPDATE nem DELETE. Fechar a linha passa por cuscuz_audit_finish().
DROP POLICY IF EXISTS cuscuz_audit_log_insert ON cuscuz_audit_log;
CREATE POLICY cuscuz_audit_log_insert ON cuscuz_audit_log
  FOR INSERT TO service_role WITH CHECK (true);

DROP POLICY IF EXISTS cuscuz_audit_log_select ON cuscuz_audit_log;
CREATE POLICY cuscuz_audit_log_select ON cuscuz_audit_log
  FOR SELECT TO service_role USING (true);

REVOKE UPDATE, DELETE, TRUNCATE ON cuscuz_audit_log FROM service_role, authenticated, anon;

INSERT INTO schema_migrations (version, name) VALUES ('0001', 'core_identity')
ON CONFLICT (version) DO NOTHING;

NOTIFY pgrst, 'reload schema';
