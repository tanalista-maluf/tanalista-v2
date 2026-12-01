-- Evento criado (ou remarcado) com menos de 24h entre a criação e o início
-- não tem conferência automática de mínimo de participantes: min_check_at
-- fica nulo (ver src/features/eventos/min-check.ts), e o cancelamento por
-- mínimo não atingido passa a ser sempre manual, a critério do organizador.
--
-- A CHECK min_check_before_start (min_check_at < starts_at) já aceita NULL
-- sem mudança — uma CHECK só barra quando a expressão dá FALSE, nunca quando
-- dá NULL. Só a NOT NULL original precisa sair.
ALTER TABLE events ALTER COLUMN min_check_at DROP NOT NULL;

-- event-min-check: explícito sobre ignorar eventos sem conferência automática
-- (min_check_at nulo também já falha a comparação `<= now()` sozinho, mas
-- fica mais claro e à prova de mudança futura com a condição escrita aqui).
SELECT cron.unschedule('event-min-check');

SELECT cron.schedule(
  'event-min-check',
  '*/15 * * * *',
  $$
    -- Abertos cujo prazo de conferência já passou (normalmente T-12h). Eventos
    -- que começaram há mais de 2 horas ficam de fora: já aconteceram. Sem
    -- min_check_at (criado com menos de 24h para o início): nunca entra aqui,
    -- o cancelamento por mínimo não atingido é manual.
    UPDATE events
    SET status = 'PENDING'
    WHERE status = 'OPEN'
      AND min_check_at IS NOT NULL
      AND min_check_at <= now()
      AND starts_at > now() - INTERVAL '2 hours';

    -- Cancelar os PENDING abaixo do mínimo, reembolsando e avisando cada
    -- inscrito e o organizador
    DO $do$
    DECLARE
      ev RECORD;
      part RECORD;
      refund_amount BIGINT;
    BEGIN
      FOR ev IN
        SELECT e.id, e.title, e.price, e.organizer_id
        FROM events e
        WHERE e.status = 'PENDING'
          AND e.min_participants IS NOT NULL
          AND (
            SELECT COUNT(*) FROM participations p
            WHERE p.event_id = e.id AND p.status = 'CONFIRMED'
          ) < e.min_participants
      LOOP
        FOR part IN
          SELECT p.id, p.user_id, p.coupon_id
          FROM participations p
          WHERE p.event_id = ev.id AND p.status = 'CONFIRMED'
        LOOP
          -- Mesmas funções que o app usa no cancelamento manual
          refund_amount := refund_participation_payments(
            part.id, part.user_id, ev.id,
            'Reembolso: ' || ev.title || ' (mínimo não atingido)'
          );
          PERFORM release_coupon_use(part.coupon_id, part.user_id, ev.id);

          INSERT INTO notifications (user_id, type, title, body, data)
          VALUES (
            part.user_id,
            'EVENT_CANCELLED',
            'Evento cancelado',
            '"' || ev.title || '" foi cancelado por não atingir o mínimo de participantes.'
              || CASE WHEN refund_amount > 0 THEN ' Seu pagamento foi estornado para a carteira.' ELSE '' END,
            jsonb_build_object('event_id', ev.id)
          );
        END LOOP;

        UPDATE events SET status = 'CANCELLED' WHERE id = ev.id;

        INSERT INTO notifications (user_id, type, title, body, data)
        VALUES (
          ev.organizer_id,
          'EVENT_CANCELLED',
          'Evento cancelado — mínimo não atingido',
          'Seu evento "' || ev.title || '" foi cancelado automaticamente por não atingir o mínimo de participantes.',
          jsonb_build_object('event_id', ev.id)
        );
      END LOOP;
    END
    $do$;

    -- Confirmar os PENDING que atingiram o mínimo (ou não exigem mínimo) e
    -- avisar o organizador e os inscritos
    WITH confirmed AS (
      UPDATE events e
      SET status = 'CONFIRMED'
      WHERE e.status = 'PENDING'
        AND (
          e.min_participants IS NULL
          OR (
            SELECT COUNT(*) FROM participations p
            WHERE p.event_id = e.id AND p.status = 'CONFIRMED'
          ) >= e.min_participants
        )
      RETURNING e.id, e.title, e.organizer_id
    ),
    organizer_notice AS (
      INSERT INTO notifications (user_id, type, title, body, data)
      SELECT
        c.organizer_id,
        'EVENT_CONFIRMED',
        'Evento confirmado!',
        'Seu evento "' || c.title || '" atingiu o mínimo de participantes e foi confirmado.',
        jsonb_build_object('event_id', c.id)
      FROM confirmed c
    )
    INSERT INTO notifications (user_id, type, title, body, data)
    SELECT
      p.user_id,
      'EVENT_CONFIRMED',
      'Evento confirmado',
      '"' || c.title || '" atingiu o mínimo de participantes e vai acontecer.',
      jsonb_build_object('event_id', c.id)
    FROM confirmed c
    JOIN participations p ON p.event_id = c.id AND p.status = 'CONFIRMED'
    WHERE p.user_id <> c.organizer_id;
  $$
);
