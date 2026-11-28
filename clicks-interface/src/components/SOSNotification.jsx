import React, { useState, useEffect } from 'react';
import './SOSNotification.css';
import NotificationQueueNote from './NotificationQueueNote.jsx';
import { curShort } from '../utils/market';

/** "3:07" from seconds. */
function formatWait(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The local time `datetime-local` wants, a minute from now. */
function minScheduleValue() {
  const d = new Date(Date.now() + 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Why this SOS is on screen again, if it is. */
function realertText(sosData) {
  const level = Number(sosData.escalation_level) || 0;
  switch (sosData.realert) {
    case 'escalated':
      if (level >= 3) return 'Still nobody on it. The customer has been told to call us.';
      if (level === 2) return 'Still nobody on it. On-call has been paged.';
      return 'Still waiting for a dispatcher.';
    case 'released':
      return sosData.release_reason === 'handed_back'
        ? 'Back in the queue: the dispatcher who had it handed it back.'
        : 'Back in the queue: the dispatcher who had it made no job and went quiet.';
    case 'missed':
      return 'Arrived while your connection was down.';
    default:
      return '';
  }
}

function SOSNotification({
  sosData,
  onCreateJob,
  onSchedule,
  onCloseNotAJob,
  onDismiss,
  queueCount = 0,
}) {
  const [timeLeft, setTimeLeft] = useState(60);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [mode, setMode] = useState('actions');
  const [serviceType, setServiceType] = useState(sosData.service_type || '');
  const [scheduledFor, setScheduledFor] = useState('');
  const [closeReason, setCloseReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const expiresAt = sosData.expires_at
      ? new Date(sosData.expires_at)
      : new Date(Date.now() + 60000);

    const tick = () => {
      const now = new Date();
      setNowMs(now.getTime());
      setTimeLeft(Math.max(0, Math.floor((expiresAt - now) / 1000)));
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [sosData.expires_at]);

  const customer = sosData.customer || {};
  const vehicle = sosData.vehicle || {};
  const location = sosData.location || {};
  const upcoming = Array.isArray(sosData.upcoming_bookings) ? sosData.upcoming_bookings : [];
  const level = Number(sosData.escalation_level) || 0;
  const balance = Number(sosData.outstanding_balance) || 0;
  const waitedSeconds = sosData.createdAt
    ? (nowMs - new Date(sosData.createdAt).getTime()) / 1000
    : null;
  const reason = realertText(sosData);

  // Each action returns true when it worked; the popup then goes. On false
  // the server refused (the reason is shown) and the popup stays.
  const run = async (action) => {
    if (busy) return;
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  const submitSchedule = () =>
    run(async () => {
      if (!scheduledFor || !onSchedule) return;
      await onSchedule(sosData, {
        service_type: serviceType.trim() || 'Roadside service',
        scheduled_for: new Date(scheduledFor).toISOString(),
      });
    });

  const submitClose = () =>
    run(async () => {
      if (!closeReason.trim() || !onCloseNotAJob) return;
      await onCloseNotAJob(sosData, closeReason.trim());
    });

  const createJob = () => run(async () => onCreateJob(sosData));

  return (
    <div className="sos-notification-overlay">
      <div className="sos-notification-modal">
        <div className="sos-header">
          <div className="biz-job-header-titles">
            <h2 className="sos-header-title">Emergency SOS Request</h2>
            {level > 0 && (
              <span className={`biz-job-header-tag sos-level-tag sos-level-tag--l${Math.min(level, 3)}`}>
                Escalated · level {level}
              </span>
            )}
          </div>
          <button className="sos-close-btn" onClick={onDismiss} aria-label="Dismiss">
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M11 1L1 11M1 1L11 11" stroke="#98A2B3" strokeWidth="1.67" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
        </div>

        <div className="sos-content">
          <NotificationQueueNote queueCount={queueCount} />

          {reason && (
            <div className="sos-realert-note" role="status">
              {reason}
            </div>
          )}

          <div className="sos-timer">
            <span className="sos-timer-label">
              {sosData.after_hours
                ? "After hours — still open:"
                : timeLeft > 0
                  ? "Contact promise:"
                  : "Overdue — still open:"}
            </span>
            <span className="sos-timer-value">
              {timeLeft > 0 ? `${timeLeft}S` : "OPEN"}
            </span>
          </div>

          {waitedSeconds != null && (
            <p className="sos-waited">Waiting {formatWait(waitedSeconds)}</p>
          )}

          {balance > 0 && (
            <div className="sos-balance-note">
              <strong>
                Unpaid balance: {curShort()} {balance.toLocaleString()}
              </strong>
              <span>From earlier jobs. Collect it on this job; never refuse help.</span>
            </div>
          )}

          {upcoming.length > 0 && (
            <div className="sos-section">
              <h3 className="sos-section-title">Existing booking</h3>
              {upcoming.map((b, i) => (
                <p key={b.id || b._id || i} className="sos-info-value">
                  {b.service_type} · {b.scheduled_for
                    ? new Date(b.scheduled_for).toLocaleString()
                    : "scheduled"}
                  {b.overdue ? " (overdue)" : ""}
                </p>
              ))}
            </div>
          )}

          <div className="sos-section">
            <h3 className="sos-section-title">Customer Information</h3>
            <div className="sos-info-row">
              <div className="sos-info-group">
                <span className="sos-info-label">Name</span>
                <span className="sos-info-value">{customer.name || 'Unknown'}</span>
              </div>
              <div className="sos-info-group">
                <span className="sos-info-label">Contact Number</span>
                <span className="sos-info-value">{customer.phone || 'Unknown'}</span>
              </div>
            </div>
          </div>

          <div className="sos-section">
            <h3 className="sos-section-title">Vehicle Details</h3>
            <div className="sos-info-row">
              <div className="sos-info-column">
                <div className="sos-info-group">
                  <span className="sos-info-label">Make</span>
                  <span className="sos-info-value">{vehicle.make || 'Unknown'}</span>
                </div>
                <div className="sos-info-group">
                  <span className="sos-info-label">Year</span>
                  <span className="sos-info-value">{vehicle.year || 'Unknown'}</span>
                </div>
                <div className="sos-info-group">
                  <span className="sos-info-label">License Plate</span>
                  <span className="sos-info-value">{vehicle.plate || vehicle.licensePlate || 'Unknown'}</span>
                </div>
              </div>
              <div className="sos-info-column">
                <div className="sos-info-group">
                  <span className="sos-info-label">Model</span>
                  <span className="sos-info-value">{vehicle.model || 'Unknown'}</span>
                </div>
                <div className="sos-info-group">
                  <span className="sos-info-label">Color</span>
                  <span className="sos-info-value">{vehicle.color || 'Unknown'}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="sos-section">
            <h3 className="sos-section-title">Location</h3>
            <div className="sos-location-row">
              <div className="sos-location-item">
                <span className="sos-info-label">Lat</span>
                <span className="sos-info-value">{location.latitude?.toFixed?.(7) || location.latitude || 'Unknown'}</span>
              </div>
              <div className="sos-location-item">
                <span className="sos-info-label">Long</span>
                <span className="sos-info-value">{location.longitude?.toFixed?.(8) || location.longitude || 'Unknown'}</span>
              </div>
            </div>
          </div>

          {mode === 'schedule' && (
            <div className="sos-section">
              <h3 className="sos-section-title">Book for later</h3>
              <input
                className="sos-inbox-select"
                placeholder="Service type"
                value={serviceType}
                onChange={(e) => setServiceType(e.target.value)}
              />
              <input
                className="sos-inbox-select"
                type="datetime-local"
                min={minScheduleValue()}
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                style={{ marginTop: 8 }}
              />
              <p className="sos-form-hint">The SOS is closed and the customer is told the time.</p>
            </div>
          )}

          {mode === 'close' && (
            <div className="sos-section">
              <h3 className="sos-section-title">Close: not a job</h3>
              <input
                className="sos-inbox-select"
                placeholder="Reason the customer will see"
                maxLength={300}
                value={closeReason}
                onChange={(e) => setCloseReason(e.target.value)}
              />
              <p className="sos-form-hint">For a duplicate, a prank, or a problem solved on the phone.</p>
            </div>
          )}

        </div>

        <div className="sos-footer">
          {mode === 'actions' && (
            <>
              <button
                type="button"
                className="sos-dismiss-btn"
                onClick={onDismiss}
                disabled={busy}
              >
                Dismiss
              </button>
              {onCloseNotAJob && (
                <button
                  type="button"
                  className="sos-btn-create-job sos-btn-muted"
                  onClick={() => setMode('close')}
                  disabled={busy}
                >
                  Not a job
                </button>
              )}
              {onSchedule && (
                <button
                  type="button"
                  className="sos-btn-create-job sos-btn-secondary"
                  onClick={() => setMode('schedule')}
                  disabled={busy}
                >
                  Schedule
                </button>
              )}
              <button className="sos-btn-create-job" onClick={createJob} disabled={busy}>
                {busy ? 'Claiming…' : 'Create job'}
              </button>
            </>
          )}
          {mode === 'schedule' && (
            <>
              <button
                type="button"
                className="sos-dismiss-btn"
                onClick={() => setMode('actions')}
                disabled={busy}
              >
                Back
              </button>
              <button className="sos-btn-create-job" disabled={busy || !scheduledFor} onClick={submitSchedule}>
                {busy ? 'Booking…' : 'Confirm booking'}
              </button>
            </>
          )}
          {mode === 'close' && (
            <>
              <button
                type="button"
                className="sos-dismiss-btn"
                onClick={() => setMode('actions')}
                disabled={busy}
              >
                Back
              </button>
              <button className="sos-btn-create-job" disabled={busy || !closeReason.trim()} onClick={submitClose}>
                {busy ? 'Closing…' : 'Close request'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default SOSNotification;
