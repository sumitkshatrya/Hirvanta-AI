import React, { useEffect, useState } from 'react';
import { Plus, RefreshCw, Sparkles, Send } from 'lucide-react';
import { api } from '../lib/api';

export const EmailCenterPage: React.FC = () => {
  const [accounts, setAccounts] = useState<any[]>([]);
  const [messages, setMessages] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [connectingGmail, setConnectingGmail] = useState(false);
  const [feedPage, setFeedPage] = useState(1);
  const MESSAGES_PER_PAGE = 5;
  const [showConnectModal, setShowConnectModal] = useState(false);
  const [smtpForm, setSmtpForm] = useState({
    emailAddress: '',
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    user: '',
    pass: '',
  });
  const [previewInput, setPreviewInput] = useState({
    senderEmail: 'recruiter@company.com',
    subject: 'Interview Invitation - Software Engineer',
    body: 'We reviewed your application and would like to schedule a 45-minute video interview on Thursday: https://calendly.com/team/interview',
  });
  const [previewResult, setPreviewResult] = useState<any>(null);
  const [replyDraft, setReplyDraft] = useState<{ subject: string; body: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadEmailCenter = async () => {
    setLoading(true);
    try {
      const [accRes, feedRes] = await Promise.allSettled([
        api.get('/email/accounts'),
        api.get('/email/feed'),
      ]);
      if (accRes.status === 'fulfilled') setAccounts(accRes.value.data.accounts || []);
      if (feedRes.status === 'fulfilled') {
        setMessages(feedRes.value.data.messages || []);
        setFeedPage(1);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadEmailCenter();
  }, []);

  useEffect(() => {
    if (!showConnectModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowConnectModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showConnectModal]);

  const handleSyncGmail = async () => {
    setSyncing(true);
    setNotice(null);
    try {
      const res = await api.post('/email/sync');
      setNotice(res.data.message);
      await loadEmailCenter();
    } catch (err: any) {
      setNotice(err.response?.data?.message || err.message);
      await loadEmailCenter();
    } finally {
      setSyncing(false);
    }
  };

  const handleConnectGmail = async () => {
    setConnectingGmail(true);
    setNotice(null);
    try {
      const res = await api.get('/auth/google/url');
      if (res.data?.authUrl) {
        window.location.href = res.data.authUrl;
      }
    } catch (err: any) {
      setNotice(`Google OAuth error: ${err.response?.data?.message || err.message}`);
    } finally {
      setConnectingGmail(false);
    }
  };

  const handleConnectSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const res = await api.post('/email/connect-smtp', {
        ...smtpForm,
        port: Number(smtpForm.port) || 465,
      });
      setNotice(res.data.message);
      setShowConnectModal(false);
      await loadEmailCenter();
    } catch (err: any) {
      alert(`SMTP verification failed: ${err.response?.data?.message || err.message}`);
    }
  };

  const handleTestNotification = async () => {
    setNotice(null);
    try {
      const res = await api.post('/email/test-notification');
      setNotice(res.data.message);
    } catch (err: any) {
      setNotice(err.response?.data?.message || err.message);
    }
  };

  const handleClassifyPreview = async () => {
    try {
      const [classRes, draftRes] = await Promise.all([
        api.post('/email/classify-preview', previewInput),
        api.post('/email/reply-draft', previewInput),
      ]);
      setPreviewResult(classRes.data.analysis);
      setReplyDraft(draftRes.data.draft);
    } catch (err: any) {
      setNotice(err.response?.data?.message || err.message);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-adaptive text-white tracking-tight">
            Email & Recruiter Intelligence
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Sync Gmail via OAuth 2.0, verify SMTP accounts, classify recruiter emails, and draft professional replies.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleSyncGmail}
            disabled={syncing}
            className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing Inbox...' : 'Sync Gmail Inbox'}</span>
          </button>

          <button
            onClick={handleConnectGmail}
            disabled={connectingGmail}
            className="h-9 px-3.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${connectingGmail ? 'animate-spin' : ''}`} />
            <span>{connectingGmail ? 'Redirecting...' : 'Reconnect Gmail'}</span>
          </button>

          <button
            onClick={handleTestNotification}
            className="h-9 px-3.5 rounded-lg border border-slate-700 hover:bg-slate-800/50 text-xs font-medium text-adaptive text-slate-200 inline-flex items-center gap-1.5"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Test Alert</span>
          </button>

          <button
            onClick={() => setShowConnectModal(true)}
            className="h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Connect SMTP</span>
          </button>
        </div>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/25 text-xs text-blue-300">
          {notice}
        </div>
      )}

      {/* Connected Accounts */}
      <div className="space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">Verified Mailboxes</h3>
        {loading ? (
          <div className="p-8 text-center text-xs text-slate-500">Loading email accounts...</div>
        ) : accounts.length === 0 ? (
          <div className="p-6 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 text-xs text-slate-400">
            No verified mailbox connected yet. Connect Gmail OAuth from Integrations or configure verified SMTP above.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {accounts.map((acc) => (
              <div key={acc._id} className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm text-adaptive text-white">{acc.emailAddress}</span>
                  <span
                    className={`text-[10px] font-mono px-2 py-0.5 rounded border uppercase ${
                      acc.isVerified
                        ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                        : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                    }`}
                  >
                    {acc.provider} • {acc.isVerified ? 'verified' : 'reconnect required'}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Sent today: {acc.emailsSentToday || 0} / {acc.dailyQuota || 50}
                  {acc.lastSyncedAt ? ` • Last synced: ${new Date(acc.lastSyncedAt).toLocaleString()}` : ''}
                </p>
                {!acc.isVerified && acc.verificationError && (
                  <p className="text-[11px] text-amber-300/90 pt-1">{acc.verificationError}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Synced Recruiter Feed */}
      <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Classified Recruiter Communications ({messages.length})
          </h3>
          {messages.length > MESSAGES_PER_PAGE && (
            <span className="text-[11px] text-slate-400">
              Page {Math.min(feedPage, Math.ceil(messages.length / MESSAGES_PER_PAGE))} of{' '}
              {Math.ceil(messages.length / MESSAGES_PER_PAGE)}
            </span>
          )}
        </div>
        {messages.length === 0 ? (
          <p className="text-xs text-slate-500">No recruiter emails classified yet. Click &quot;Sync Gmail Inbox&quot; after connecting Gmail.</p>
        ) : (
          <>
            <div className="space-y-2.5">
              {messages
                .slice(
                  (Math.min(feedPage, Math.ceil(messages.length / MESSAGES_PER_PAGE)) - 1) * MESSAGES_PER_PAGE,
                  Math.min(feedPage, Math.ceil(messages.length / MESSAGES_PER_PAGE)) * MESSAGES_PER_PAGE
                )
                .map((m) => (
                  <div key={m._id} className="p-3.5 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-adaptive text-white">{m.title}</span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 uppercase">
                        {m.metadata?.classification}
                      </span>
                    </div>
                    <p className="text-slate-400 text-[11px]">{m.message}</p>
                  </div>
                ))}
            </div>
            {messages.length > MESSAGES_PER_PAGE && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
                <span className="text-[11px] text-slate-400">
                  Showing {(Math.min(feedPage, Math.ceil(messages.length / MESSAGES_PER_PAGE)) - 1) * MESSAGES_PER_PAGE + 1}–
                  {Math.min(
                    Math.min(feedPage, Math.ceil(messages.length / MESSAGES_PER_PAGE)) * MESSAGES_PER_PAGE,
                    messages.length
                  )}{' '}
                  of {messages.length}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setFeedPage((p) => Math.max(1, p - 1))}
                    disabled={feedPage <= 1}
                    className="h-7 px-2.5 rounded-lg border border-slate-700 hover:bg-slate-800/60 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-medium text-slate-200"
                  >
                    Previous
                  </button>
                  {Array.from({ length: Math.ceil(messages.length / MESSAGES_PER_PAGE) }, (_, i) => i + 1).map((pageNum) => (
                    <button
                      key={pageNum}
                      type="button"
                      onClick={() => setFeedPage(pageNum)}
                      className={`h-7 min-w-7 px-2 rounded-lg text-[11px] font-medium border ${
                        pageNum === Math.min(feedPage, Math.ceil(messages.length / MESSAGES_PER_PAGE))
                          ? 'bg-blue-600 border-blue-500 text-white'
                          : 'border-slate-700 hover:bg-slate-800/60 text-slate-300'
                      }`}
                    >
                      {pageNum}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setFeedPage((p) => Math.min(Math.ceil(messages.length / MESSAGES_PER_PAGE), p + 1))}
                    disabled={feedPage >= Math.ceil(messages.length / MESSAGES_PER_PAGE)}
                    className="h-7 px-2.5 rounded-lg border border-slate-700 hover:bg-slate-800/60 disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-medium text-slate-200"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Classifier & Reply Draft Tool */}
      <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5 text-blue-400" />
          <span>Recruiter Email Classifier & Reply Drafter</span>
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <input
            type="text"
            value={previewInput.senderEmail}
            onChange={(e) => setPreviewInput({ ...previewInput, senderEmail: e.target.value })}
            placeholder="Sender email"
            className="h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-adaptive text-white"
          />
          <input
            type="text"
            value={previewInput.subject}
            onChange={(e) => setPreviewInput({ ...previewInput, subject: e.target.value })}
            placeholder="Subject"
            className="h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-adaptive text-white"
          />
          <textarea
            rows={3}
            value={previewInput.body}
            onChange={(e) => setPreviewInput({ ...previewInput, body: e.target.value })}
            className="sm:col-span-2 p-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-adaptive text-white"
          />
        </div>
        <button
          type="button"
          onClick={handleClassifyPreview}
          className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
        >
          Analyze & Draft Reply
        </button>

        {previewResult && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs pt-2">
            <div className="p-3.5 rounded-xl surface-subpanel bg-slate-950 border border-slate-800 space-y-1">
              <div className="font-semibold text-blue-400">
                Classification: {previewResult.classification} ({previewResult.confidence}%)
              </div>
              {previewResult.extractedDetails?.meetingLink && (
                <div className="text-emerald-400 font-mono truncate">
                  Link: {previewResult.extractedDetails.meetingLink}
                </div>
              )}
              {previewResult.extractedDetails?.interviewDates?.length > 0 && (
                <div className="text-slate-300">
                  Dates: {previewResult.extractedDetails.interviewDates.join(', ')}
                </div>
              )}
            </div>

            {replyDraft && (
              <div className="p-3.5 rounded-xl surface-subpanel bg-slate-950 border border-slate-800 space-y-1">
                <div className="font-semibold text-emerald-400">Draft Reply ({replyDraft.subject})</div>
                <p className="text-slate-300 whitespace-pre-wrap text-[11px]">{replyDraft.body}</p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Connect SMTP Modal */}
      {showConnectModal && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowConnectModal(false);
          }}
        >
          <div className="surface-panel bg-[#0f131d] border border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-bold text-sm text-adaptive text-white">Verify & Connect SMTP Account</h3>
              <button onClick={() => setShowConnectModal(false)} className="text-slate-400 hover:text-white">
                ✕
              </button>
            </div>
            <form onSubmit={handleConnectSmtp} className="space-y-3 text-xs">
              <input
                type="email"
                required
                value={smtpForm.emailAddress}
                onChange={(e) => setSmtpForm({ ...smtpForm, emailAddress: e.target.value })}
                placeholder="Email address"
                className="w-full h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-adaptive text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={smtpForm.host}
                  onChange={(e) => setSmtpForm({ ...smtpForm, host: e.target.value })}
                  placeholder="smtp.gmail.com"
                  className="h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-adaptive text-white"
                />
                <input
                  type="number"
                  required
                  min={1}
                  max={65535}
                  value={smtpForm.port || ''}
                  onChange={(e) => {
                    const parsed = parseInt(e.target.value, 10);
                    setSmtpForm({ ...smtpForm, port: Number.isNaN(parsed) ? 0 : parsed });
                  }}
                  className="h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-adaptive text-white"
                />
              </div>
              <input
                type="text"
                required
                value={smtpForm.user}
                onChange={(e) => setSmtpForm({ ...smtpForm, user: e.target.value })}
                placeholder="SMTP username"
                className="w-full h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-adaptive text-white"
              />
              <input
                type="password"
                required
                value={smtpForm.pass}
                onChange={(e) => setSmtpForm({ ...smtpForm, pass: e.target.value })}
                placeholder="App password"
                className="w-full h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-adaptive text-white"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowConnectModal(false)}
                  className="h-8 px-3 rounded-lg text-slate-400"
                >
                  Cancel
                </button>
                <button type="submit" className="h-8 px-4 rounded-lg bg-blue-600 text-white font-semibold">
                  Verify & Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
