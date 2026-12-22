import React, { useEffect, useState } from 'react';
import { MessageSquare, Send, Plus } from 'lucide-react';
import { api } from '../lib/api';

export const WhatsAppCenterPage: React.FC = () => {
  const [account, setAccount] = useState<any>(null);
  const [health, setHealth] = useState<{ connected: boolean; problem?: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [sendingTest, setSendingTest] = useState(false);
  const [testPhone, setTestPhone] = useState('');
  const [showConfig, setShowConfig] = useState(false);
  const [configForm, setConfigForm] = useState({
    phoneNumberId: '',
    wabaId: '',
    businessPhoneNumber: '',
    accessToken: '',
  });
  const [notice, setNotice] = useState<string | null>(null);

  const fetchAccount = async () => {
    setLoading(true);
    try {
      const [accRes, profileRes] = await Promise.allSettled([
        api.get('/whatsapp/account'),
        api.get('/profile'),
      ]);
      if (accRes.status === 'fulfilled') {
        setAccount(accRes.value.data.account);
        setHealth(accRes.value.data.health);
      }
      if (profileRes.status === 'fulfilled' && profileRes.value.data?.profile?.phone) {
        setTestPhone(profileRes.value.data.profile.phone);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAccount();
  }, []);

  const handleConfigure = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const res = await api.post('/whatsapp/configure', configForm);
      setNotice(res.data.message);
      setShowConfig(false);
      setConfigForm(form => ({ ...form, accessToken: '' }));
      await fetchAccount();
    } catch (err: any) {
      alert(err.response?.data?.message || err.message);
    }
  };

  const handleSendTest = async () => {
    if (!testPhone.trim()) {
      alert('Enter a recipient phone number with country code.');
      return;
    }
    setSendingTest(true);
    setNotice(null);
    try {
      const res = await api.post('/whatsapp/send-test', {
        recipientPhone: testPhone.trim(),
        templateName: account?.approvedTemplates?.[0]?.name || 'hello_world',
      });
      setNotice(res.data.message || 'WhatsApp message dispatched.');
    } catch (err: any) {
      setNotice(err.response?.data?.message || err.message);
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-adaptive text-white tracking-tight">
            WhatsApp Business Cloud API
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Official Meta Cloud API integration for verified interview alerts and application notifications.
          </p>
        </div>

        <button
          onClick={() => setShowConfig(true)}
          className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{account?.isVerified ? 'Update Credentials' : 'Connect Meta WABA'}</span>
        </button>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/25 text-xs text-blue-300">
          {notice}
        </div>
      )}

      {/* Account Status */}
      <div className="p-6 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <span className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              Connection Status
            </span>
            <h3 className="text-base font-bold text-adaptive text-white mt-1">
              {loading
                ? 'Checking...'
                : account?.isVerified
                ? account.businessPhoneNumber
                : health?.problem || (health?.connected ? 'Server phone number verified' : 'No Meta WhatsApp Account Connected')}
            </h3>
          </div>
          <span
            className={`text-[10px] font-bold px-2.5 py-1 rounded-full border uppercase font-mono ${
              health?.connected
                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25'
                : 'bg-slate-800 text-slate-400 border-slate-700'
            }`}
          >
            {health?.connected ? 'Verified & Active' : 'Not Connected'}
          </span>
        </div>

        {account?.isVerified && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs">
            <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
              <span className="text-slate-500">Phone Number ID</span>
              <p className="font-mono text-slate-300 mt-0.5 truncate">{account.phoneNumberId}</p>
            </div>
            <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
              <span className="text-slate-500">Sent Today / Quota</span>
              <p className="font-bold text-white mt-0.5">
                {account.messagesSentToday || 0} / {account.dailyQuota || 25}
              </p>
            </div>
            <div className="p-3 rounded-xl surface-subpanel bg-slate-950/60 border border-slate-800/80">
              <span className="text-slate-500">Approved Templates</span>
              <p className="font-bold text-emerald-400 mt-0.5">
                {account.approvedTemplates?.length || 0} synced from Meta
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Synced Templates */}
      {account?.approvedTemplates?.length > 0 && (
        <div className="space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Synced Meta Templates
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {account.approvedTemplates.map((tpl: any, idx: number) => (
              <div key={idx} className="p-4 rounded-xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-xs text-white">{tpl.name}</span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400">
                    {tpl.status}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500">
                  {tpl.category} • {tpl.language}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Test Dispatch */}
      <div className="p-5 rounded-2xl surface-panel bg-[#0f131d] border border-slate-800/80 space-y-3">
        <h3 className="text-sm font-bold text-adaptive text-white flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-emerald-400" />
          <span>Send Verification Message</span>
        </h3>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <input
            type="text"
            value={testPhone}
            onChange={(e) => setTestPhone(e.target.value)}
            placeholder="E.164 Phone e.g. +14155551234"
            className="w-full sm:w-64 h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-xs text-adaptive text-white"
          />
          <button
            onClick={handleSendTest}
            disabled={sendingTest}
            className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{sendingTest ? 'Sending...' : 'Send Test Template'}</span>
          </button>
        </div>
      </div>

      {showConfig && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowConfig(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setShowConfig(false);
          }}
          tabIndex={-1}
        >
          <div className="surface-panel bg-[#0f131d] border border-slate-800 rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="font-bold text-sm text-adaptive text-white">Verify Meta WhatsApp Cloud API</h3>
              <button onClick={() => setShowConfig(false)} className="text-slate-400 hover:text-white">
                ✕
              </button>
            </div>
            <form onSubmit={handleConfigure} className="space-y-3 text-xs">
              <input
                type="text"
                required
                value={configForm.phoneNumberId}
                onChange={(e) => setConfigForm({ ...configForm, phoneNumberId: e.target.value })}
                placeholder="Meta Phone Number ID"
                className="w-full h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-adaptive text-white"
              />
              <input
                type="text"
                required
                value={configForm.wabaId}
                onChange={(e) => setConfigForm({ ...configForm, wabaId: e.target.value })}
                placeholder="WhatsApp Business Account ID (WABA ID)"
                className="w-full h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-adaptive text-white"
              />
              <input
                type="text"
                required
                value={configForm.businessPhoneNumber}
                onChange={(e) => setConfigForm({ ...configForm, businessPhoneNumber: e.target.value })}
                placeholder="Business Phone Number"
                className="w-full h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-adaptive text-white"
              />
              <input
                type="password"
                required
                value={configForm.accessToken}
                onChange={(e) => setConfigForm({ ...configForm, accessToken: e.target.value })}
                placeholder="Meta System User Access Token"
                className="w-full h-9 px-3 surface-subpanel bg-slate-950 border border-slate-800 rounded-lg text-adaptive text-white"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowConfig(false)} className="h-8 px-3 text-slate-400">
                  Cancel
                </button>
                <button type="submit" className="h-8 px-4 rounded-lg bg-blue-600 text-white font-semibold">
                  Verify & Connect
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
