import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../lib/supabase';
import { Link, useNavigate } from 'react-router-dom';
import {
  Send, Search, RefreshCw, MessageSquare,
  ShieldCheck, ArrowLeft, Users,
  Image, Paperclip, Edit3, Star,
  MoreHorizontal, ChevronDown, ChevronRight, ExternalLink, FileText, Briefcase
} from 'lucide-react';

const MessagingWorkspace = ({ initialRecipient = null, showInvites = false }) => {
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingInvites, setPendingInvites] = useState([]);
  const [inviteBusy, setInviteBusy] = useState({});
  const [invitesOpen, setInvitesOpen] = useState(false);
  const [acceptingAll, setAcceptingAll] = useState(false);
  const [conversations, setConversations] = useState([]);
  const [selectedRecipient, setSelectedRecipient] = useState(null);
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [activeTab, setActiveTab] = useState('Focused');
  const [currentUser, setCurrentUser] = useState(null);
  const [isEmployer, setIsEmployer] = useState(false);
  const messagesEndRef = useRef(null);

  // Mobile master-detail: which pane is showing on narrow widths — desktop
  // ignores this entirely and always shows both panes (see CSS).
  const [mobileView, setMobileView] = useState('list');

  // File sending states
  const fileInputRef = useRef(null);
  const imageInputRef = useRef(null);
  const [attachedFile, setAttachedFile] = useState(null);
  const [uploadingFile, setUploadingFile] = useState(false);

  // Connection Gate states
  const [canMessage, setCanMessage] = useState(true);
  const [checkingGate, setCheckingGate] = useState(false);

  // 1. Initialize and load dynamic active recipients (connections + message threads)
  useEffect(() => {
    const initializeChat = async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const user = session?.user;
      if (!user) return;
      setCurrentUser(user);

      const metadataRole = user.user_metadata?.role;
      if (metadataRole === 'candidate') {
        localStorage.removeItem('employer_session');
      }
      setIsEmployer(metadataRole === 'employer' || (metadataRole !== 'candidate' && !!localStorage.getItem('employer_session')));

      try {
        // Fetch accepted connections
        const { data: activeConns } = await supabase
          .from('connections')
          .select('*')
          .eq('status', 'accepted')
          .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`);

        // Fetch message history metadata from public.chat_messages
        const { data: allUserMsgs } = await supabase
          .from('chat_messages')
          .select('sender_id, receiver_id, content, created_at')
          .or(`sender_id.eq.${user.id},receiver_id.eq.${user.id}`)
          .order('created_at', { ascending: false });

        const partnerIds = new Set();
        const partnerMeta = {};
        if (activeConns) {
          activeConns.forEach(c => {
            partnerIds.add(c.sender_id === user.id ? c.receiver_id : c.sender_id);
          });
        }
        if (allUserMsgs) {
          allUserMsgs.forEach(m => {
            const pid = m.sender_id === user.id ? m.receiver_id : m.sender_id;
            if (!pid) return;
            partnerIds.add(pid);
            if (!partnerMeta[pid]) {
              partnerMeta[pid] = {
                hasMessages: true,
                lastMessage: m.content || '',
                lastMessageAt: m.created_at,
                unreadCount: 0,
              };
            }
            if (m.receiver_id === user.id) {
              const lastRead = localStorage.getItem(`veernxt_msg_read_${user.id}_${pid}`) || '';
              if (!lastRead || new Date(m.created_at) > new Date(lastRead)) {
                partnerMeta[pid].unreadCount += 1;
              }
            }
          });
        }

        // Resolve profiles for all partnerIds
        const idsArray = Array.from(partnerIds);
        let resolvedRecipients = [];

        // Always fetch all database profiles for sidebar lookup
        const { data: cands } = await supabase
          .from('user_profiles')
          .select('id, full_name, service_branch, trade, raw_profile_data, veer_score');
        
        const { data: emps } = await supabase
          .from('employer_profiles')
          .select('id, company_name, contact_name, designation');

        const lookup = {};
        if (cands) {
          cands.forEach(c => {
            lookup[c.id] = {
              id: c.id,
              full_name: c.full_name || 'Unnamed Candidate',
              headline: `${c.trade || 'Veteran'} • ${c.service_branch}`,
              role: 'candidate',
              veer_score: c.veer_score || 85,
              initials: (c.full_name || 'C').split(' ').map(n => n[0]).join('').toUpperCase().substring(0, 2)
            };
          });
        }
        if (emps) {
          emps.forEach(e => {
            lookup[e.id] = {
              id: e.id,
              full_name: e.contact_name || 'Unnamed Recruiter',
              headline: `${e.designation || 'Partner'} at ${e.company_name}`,
              role: 'employer',
              initials: (e.contact_name || 'E').split(' ').map(n => n[0]).join('').toUpperCase().substring(0, 2)
            };
          });
        }

        if (showInvites) {
          const { data: pending } = await supabase
            .from('connections')
            .select('id, sender_id')
            .eq('status', 'pending')
            .eq('receiver_id', user.id);
          setPendingInvites((pending || []).map(p => ({
            connectionId: p.id,
            userId: p.sender_id,
            profile: lookup[p.sender_id] || { id: p.sender_id, full_name: 'VeerNXT Member', headline: 'Member', role: 'unknown', initials: 'VM' },
          })));
        }

        if (idsArray.length > 0) {
          resolvedRecipients = idsArray.map(id => {
            const base = lookup[id] || {
              id,
              full_name: 'VeerNXT Member',
              headline: 'Transitioning Member',
              role: 'unknown',
              veer_score: 80,
              initials: 'VM'
            };
            const meta = partnerMeta[id] || { hasMessages: false, lastMessage: '', lastMessageAt: null, unreadCount: 0 };
            return {
              ...base,
              ...meta,
              hasUnread: meta.unreadCount > 0,
            };
          });
          // Sort by most recent message first, then unread, then name
          resolvedRecipients.sort((a, b) => {
            if (a.lastMessageAt && b.lastMessageAt) return new Date(b.lastMessageAt) - new Date(a.lastMessageAt);
            if (a.lastMessageAt) return -1;
            if (b.lastMessageAt) return 1;
            return (a.full_name || '').localeCompare(b.full_name || '');
          });
        }

        // No fallback here on purpose — conversations only ever contains
        // real accepted connections or people already messaged. Anyone else
        // is found via the "Find Contacts" empty-state CTA, not shown as if
        // already a contact.
        setConversations(resolvedRecipients);

        // Only auto-open a chat thread when an explicit recipient was requested
        // (e.g., clicking "Message" on a specific connection). Otherwise show the inbox list
        // so unread messages stay visible and aren't immediately marked read.
        if (initialRecipient) {
          setSelectedRecipient(initialRecipient);
          setMobileView('thread');
        }
      } catch (err) {
        console.error("Error initializing conversations list:", err);
      }
    };
    initializeChat();
  }, [initialRecipient]);

  const respondToInvite = async (invite, accept) => {
    setInviteBusy(prev => ({ ...prev, [invite.connectionId]: true }));
    try {
      const { error } = accept
        ? await supabase.from('connections').update({ status: 'accepted' }).eq('id', invite.connectionId)
        : await supabase.from('connections').delete().eq('id', invite.connectionId);
      if (error) throw error;
      setPendingInvites(prev => prev.filter(i => i.connectionId !== invite.connectionId));
      if (accept) {
        setConversations(prev => (prev.some(c => c.id === invite.userId) ? prev : [...prev, invite.profile]));
      }
    } catch (err) {
      console.error('Error responding to invitation:', err);
      alert('Could not update the invitation: ' + err.message);
    } finally {
      setInviteBusy(prev => ({ ...prev, [invite.connectionId]: false }));
    }
  };

  const acceptAllInvites = async () => {
    setAcceptingAll(true);
    try {
      const ids = pendingInvites.map(i => i.connectionId);
      const { error } = await supabase.from('connections').update({ status: 'accepted' }).in('id', ids);
      if (error) throw error;
      setConversations(prev => {
        const have = new Set(prev.map(c => c.id));
        return [...prev, ...pendingInvites.filter(i => !have.has(i.userId)).map(i => i.profile)];
      });
      setPendingInvites([]);
      setInvitesOpen(false);
    } catch (err) {
      console.error('Error accepting invitations:', err);
      alert('Could not accept the invitations: ' + err.message);
    } finally {
      setAcceptingAll(false);
    }
  };

  // 2. Check Connection Limit Guard for Selected Recipient
  useEffect(() => {
    const checkConnectionAndMessages = async () => {
      if (!currentUser || !selectedRecipient) return;
      if (currentUser.id === '00000000-0000-0000-0000-000000000000') {
        setCanMessage(true);
        return;
      }
      setCheckingGate(true);
      try {
        // 1. Check if they are connected (accepted)
        const { data: conn } = await supabase
          .from('connections')
          .select('*')
          .eq('status', 'accepted')
          .or(`and(sender_id.eq.${currentUser.id},receiver_id.eq.${selectedRecipient.id}),and(sender_id.eq.${selectedRecipient.id},receiver_id.eq.${currentUser.id})`)
          .maybeSingle();

        if (conn) {
          setCanMessage(true);
          return;
        }

        // 2. If not connected, check if a message has already been sent
        const { count } = await supabase
          .from('chat_messages')
          .select('*', { count: 'exact', head: true })
          .eq('sender_id', currentUser.id)
          .eq('receiver_id', selectedRecipient.id);

        if (count && count >= 1) {
          setCanMessage(false);
        } else {
          setCanMessage(true);
        }
      } catch (err) {
        console.error("Error checking connection messages limit:", err);
        setCanMessage(true);
      } finally {
        setCheckingGate(false);
      }
    };
    checkConnectionAndMessages();
  }, [selectedRecipient, currentUser]);

  // 3. Load message logs for selected user from actual Supabase chat_messages table
  useEffect(() => {
    if (!selectedRecipient || !currentUser) return;

    const fetchRealMessages = async () => {
      try {
        const { data, error } = await supabase
          .from('chat_messages')
          .select('*')
          .or(`and(sender_id.eq.${currentUser.id},receiver_id.eq.${selectedRecipient.id}),and(sender_id.eq.${selectedRecipient.id},receiver_id.eq.${currentUser.id})`)
          .order('created_at', { ascending: true });

        if (error) throw error;
        setMessages(data || []);
        // Mark this conversation as read
        try {
          localStorage.setItem(`veernxt_msg_read_${currentUser.id}_${selectedRecipient.id}`, new Date().toISOString());
          setConversations(prev => prev.map(c =>
            c.id === selectedRecipient.id ? { ...c, unreadCount: 0, hasUnread: false } : c
          ));
          window.dispatchEvent(new Event('veernxt:messages-read'));
        } catch { /* ignore */ }
      } catch (err) {
        console.warn('Fallback to local memory dialogue feed:', err.message);
      }
      scrollToBottom();
    };

    fetchRealMessages();
  }, [selectedRecipient, currentUser]);

  // 4. Realtime subscription for incoming messages
  useEffect(() => {
    if (!currentUser || !selectedRecipient) return;
    if (currentUser.id === '00000000-0000-0000-0000-000000000000') return;

    const channel = supabase
      .channel('public:chat_messages')
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'chat_messages'
      }, payload => {
        const newMsg = payload.new;
        const isFromRecipient = newMsg.sender_id === selectedRecipient.id && newMsg.receiver_id === currentUser.id;
        const isToRecipient = newMsg.sender_id === currentUser.id && newMsg.receiver_id === selectedRecipient.id;
        
        if (isFromRecipient || isToRecipient) {
          setMessages(prev => {
            if (prev.some(m => m.id === newMsg.id)) return prev;
            return [...prev, newMsg];
          });
          scrollToBottom();
        }
      })
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [selectedRecipient, currentUser]);

  const scrollToBottom = () => {
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 50);
  };

  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setUploadingFile(true);
    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `${Math.random().toString(36).substring(2, 15)}_${Date.now()}.${fileExt}`;
      const filePath = `${currentUser.id}/${fileName}`;
      const { data, error } = await supabase.storage
        .from('chat-attachments')
        .upload(filePath, file);

      if (error) throw error;

      const { data: { publicUrl } } = supabase.storage
        .from('chat-attachments')
        .getPublicUrl(filePath);

      setAttachedFile({
        name: file.name,
        url: publicUrl,
        type: file.type
      });
    } catch (err) {
      console.error("Error uploading file:", err);
      alert("Failed to upload attachment: " + err.message);
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSendMessage = async (textToSend) => {
    const text = typeof textToSend === 'string' ? textToSend : inputText;
    if ((!text.trim() && !attachedFile) || !selectedRecipient || !currentUser) return;

    const userMessage = {
      sender_id: currentUser.id,
      receiver_id: selectedRecipient.id,
      content: text,
      file_url: attachedFile?.url || null,
      file_name: attachedFile?.name || null,
      file_type: attachedFile?.type || null,
      created_at: new Date().toISOString()
    };

    // Optimistically update the UI
    const tempId = `msg-${Date.now()}`;
    setMessages(prev => [...prev, { ...userMessage, id: tempId }]);
    
    if (typeof textToSend !== 'string') {
      setInputText('');
    }
    setAttachedFile(null);
    scrollToBottom();

    try {
      const { data, error } = await supabase
        .from('chat_messages')
        .insert([userMessage])
        .select()
        .single();
      
      if (error) throw error;

      // Replace optimistic message with actual db record
      setMessages(prev => prev.map(m => m.id === tempId ? data : m));

      // After sending, re-check connection limits (which will block future messages if limit reached)
      const { data: conn } = await supabase
        .from('connections')
        .select('*')
        .eq('status', 'accepted')
        .or(`and(sender_id.eq.${currentUser.id},receiver_id.eq.${selectedRecipient.id}),and(sender_id.eq.${selectedRecipient.id},receiver_id.eq.${currentUser.id})`)
        .maybeSingle();

      if (!conn) {
        setCanMessage(false);
      }

    } catch (err) {
      console.error('Failed to send database message:', err.message);
    }
  };

  const getInitials = (name) => {
    if (!name) return 'V';
    return name.split(' ').map(n => n[0]).join('').toUpperCase().substring(0, 2);
  };

  const renderLinkPreview = (text) => {
    const urlRegex = /(https?:\/\/[^\s]+)/g;
    const urls = text ? text.match(urlRegex) : null;
    if (!urls) return null;
    const url = urls[0];
    let domain = 'link';
    try {
      domain = new URL(url).hostname;
    } catch (e) {}

    return (
      <a href={url} target="_blank" rel="noopener noreferrer" style={{ textDecoration: 'none', display: 'block', marginTop: '0.5rem' }}>
        <div style={{ display: 'flex', gap: '0.75rem', background: 'var(--c-bg-1, #f8fafc)', border: '1px solid var(--c-line-2, #e2e8f0)', borderRadius: '12px', padding: '0.75rem', transition: 'all 0.2s ease', cursor: 'pointer' }}>
          <div style={{ width: '40px', height: '40px', borderRadius: '8px', background: 'var(--c-tint-blue, #eef2f6)', color: 'var(--ios-olive)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <ExternalLink size={20} />
          </div>
          <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
            <h4 style={{ margin: 0, fontSize: '0.85rem', fontWeight: 700, color: 'var(--c-ink-1, #0f172a)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              Visit {domain}
            </h4>
            <p style={{ margin: '0.15rem 0 0 0', fontSize: '0.75rem', color: 'var(--c-ink-4, #64748b)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {url}
            </p>
          </div>
        </div>
      </a>
    );
  };

  return (
    <div className={`messaging-workspace-container animate-fade-in mobile-${mobileView}`}>
      {/* Sidebar: Conversation contacts & filter tabs */}
      <div className="conversations-sidebar-panel">
        {/* Search header bar */}
        <div className="sidebar-top-branding">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <button
              type="button"
              className="small-action-btn"
              onClick={() => navigate(-1)}
              aria-label="Go back"
              title="Back"
            >
              <ArrowLeft size={16} />
            </button>
            <span className="brand-title">Messaging</span>
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
            <button className="small-action-btn"><MoreHorizontal size={16} /></button>
            <button className="small-action-btn"><Edit3 size={16} /></button>
          </div>
        </div>

        {showInvites && pendingInvites.length > 0 && (
          <section className="msg-invites-card" aria-label="Network invitations">
            <div className="msg-invites-top">
              <span className="msg-invites-icon" aria-hidden="true"><Users size={18} /></span>
              <span className="msg-invites-eyebrow">Network</span>
              <span className="msg-invites-count">{pendingInvites.length} new</span>
            </div>
            <h4 className="msg-invites-heading">
              {pendingInvites.length === 1
                ? `${pendingInvites[0].profile.full_name} wants to connect`
                : `${pendingInvites.length} peers want to connect`}
            </h4>
            <p className="msg-invites-sub">{pendingInvites[0].profile.headline}</p>
            <div className="msg-invites-actions">
              <button type="button" className="msg-invite-accept" disabled={acceptingAll} onClick={acceptAllInvites}>
                {acceptingAll ? 'Accepting…' : pendingInvites.length === 1 ? 'Accept' : 'Accept All'}
              </button>
              <button type="button" className="msg-invite-review" aria-expanded={invitesOpen} onClick={() => setInvitesOpen(o => !o)}>
                {invitesOpen ? 'Hide' : 'Review'}
              </button>
            </div>
            {invitesOpen && (
              <ul className="msg-invites-list">
                {pendingInvites.map(inv => (
                  <li key={inv.connectionId} className="msg-invite-row">
                    <div className="msg-invite-avatar">{getInitials(inv.profile.full_name)}</div>
                    <div className="msg-invite-text">
                      <strong>{inv.profile.full_name}</strong>
                      <span>{inv.profile.headline}</span>
                    </div>
                    <div className="msg-invite-actions">
                      <button type="button" className="msg-invite-accept" disabled={inviteBusy[inv.connectionId]} onClick={() => respondToInvite(inv, true)}>Accept</button>
                      <button type="button" className="msg-invite-ignore" disabled={inviteBusy[inv.connectionId]} onClick={() => respondToInvite(inv, false)} aria-label={`Ignore ${inv.profile.full_name}`}>Ignore</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        <div className="sidebar-search-box">
          <Search size={16} className="search-icon-inside" />
          <input
            type="text"
            placeholder="Search messages"
            className="sidebar-search-input"
            value={searchQuery || ''}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        {/* LinkedIn-styled Category Toggles Bar */}
        <div className="category-toggles-bar">
          {['Focused', 'Connections', 'Jobs', 'Unread'].map(tab => (
            <button 
              key={tab} 
              className={`category-toggle-chip ${activeTab === tab ? 'active' : ''}`}
              onClick={() => setActiveTab(tab)}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="conversations-feed-list">
          {(() => {
            const q = (searchQuery || '').trim().toLowerCase();
            const hasAnyMessageThreads = conversations.some(c => c.hasMessages);
            const filteredConvs = conversations.filter((partner) => {
              if (q && !(partner.full_name || '').toLowerCase().includes(q) && !(partner.headline || '').toLowerCase().includes(q)) {
                return false;
              }
              if (activeTab === 'Focused') return hasAnyMessageThreads ? partner.hasMessages : true;
              if (activeTab === 'Connections') return partner.role !== 'employer';
              if (activeTab === 'Jobs') return partner.role === 'employer';
              if (activeTab === 'Unread') return (partner.unreadCount || 0) > 0 || partner.hasUnread;
              return true;
            });
            if (filteredConvs.length === 0) {
              return (
                <div className="no-contacts-empty-state">
                  <Users size={36} style={{ opacity: 0.25 }} />
                  <h4>{conversations.length === 0 ? 'No conversations yet' : `No ${activeTab.toLowerCase()} conversations`}</h4>
                  <p>
                    {conversations.length === 0
                      ? "Messages only show up here once you're connected with someone. Find people to connect with first."
                      : `No messages match the "${activeTab}" filter right now.`}
                  </p>
                  {conversations.length === 0 && (
                    <Link to={isEmployer ? '/find-candidates' : '/network'} className="btn-primary ios-pill find-contacts-btn">
                      <Users size={14} /> Find Contacts
                    </Link>
                  )}
                </div>
              );
            }
            return filteredConvs.map(partner => (
            <div
              key={partner.id}
              className={`conversation-partner-item ${selectedRecipient?.id === partner.id ? 'active' : ''}`}
              onClick={() => { setSelectedRecipient(partner); setMobileView('chat'); }}
            >
              <div className="partner-avatar-wrapper">
                <div className="partner-avatar">
                  {getInitials(partner.full_name)}
                </div>
              </div>

              <div className="partner-details">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span className="partner-name">{partner.full_name}</span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
                    {(partner.unreadCount > 0 || partner.hasUnread) && (
                      <span style={{ background: '#dc2626', color: '#fff', fontSize: '0.62rem', fontWeight: 800, padding: '0.05rem 0.38rem', borderRadius: '999px' }}>
                        {partner.unreadCount || 1}
                      </span>
                    )}
                    <span className="partner-date-tag" style={{ textTransform: 'uppercase', fontSize: '0.65rem', fontWeight: 800, color: 'var(--ios-olive)', background: 'rgba(75,107,50,0.08)', padding: '0.1rem 0.4rem', borderRadius: '100px' }}>
                      {partner.role === 'employer' ? 'Recruiter' : 'Veteran'}
                    </span>
                  </div>
                </div>
                <p className="partner-snippet" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '200px', fontWeight: partner.hasUnread ? 700 : 400 }}>
                  {partner.lastMessage || partner.headline}
                </p>
              </div>
            </div>
            ));
          })()}
        </div>
      </div>

      {/* Main Dialogue view */}
      <div className="dialogue-chat-panel">
        {selectedRecipient ? (
          <>
            {/* Header */}
            <div className="chat-header-bar">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <button type="button" className="back-to-list-btn" onClick={() => setMobileView('list')} aria-label="Back to conversations">
                  <ArrowLeft size={20} />
                </button>
                <h3 className="partner-header-title">{selectedRecipient.full_name}</h3>
              </div>

              <div className="header-actions-row">
                <button className="icon-action-btn"><MoreHorizontal size={18} /></button>
                <button className="icon-action-btn"><Star size={18} /></button>
              </div>
            </div>

            {/* Message Dialogue History */}
            <div className="chat-history-container">
              {messages.length === 0 && (
                <div style={{ margin: 'auto', textAlign: 'center', padding: '2rem 1.25rem', maxWidth: '420px', color: '#64748b' }}>
                  <p style={{ fontSize: '0.9rem', fontWeight: 600, color: '#1e293b', marginBottom: '0.4rem' }}>
                    Connected with {selectedRecipient.full_name}
                  </p>
                  <p style={{ fontSize: '0.8rem', marginBottom: '1rem', lineHeight: 1.5 }}>
                    No messages yet. Start the conversation with a quick greeting:
                  </p>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', justifyContent: 'center' }}>
                    {[
                      `Hi ${selectedRecipient.full_name?.split(' ')[0] || 'there'}, great to connect on VeerNXT!`,
                      'Would love to learn about your transition journey.',
                    ].map((starter) => (
                      <button
                        key={starter}
                        type="button"
                        onClick={() => handleSendMessage(starter)}
                        style={{
                          padding: '0.45rem 0.85rem',
                          borderRadius: '999px',
                          border: '1px solid rgba(75,107,50,0.3)',
                          background: 'rgba(75,107,50,0.07)',
                          color: '#2e4a1f',
                          fontSize: '0.76rem',
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        {starter}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {messages.map(msg => {
                const isMe = msg.sender_id === currentUser?.id;
                const timeString = msg.created_at ? new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '8:59 AM';
                return (
                  <div key={msg.id} className={`message-bubble-wrapper ${isMe ? 'sent' : 'received'}`}>
                    {!isMe && (
                      <div className="bubble-avatar-small">
                        {getInitials(selectedRecipient.full_name)}
                      </div>
                    )}
                    <div className="message-content-block">
                      <div className="message-meta-row">
                        <span className="sender-name-bold">{isMe ? 'You' : selectedRecipient.full_name}</span>
                        {selectedRecipient.role === 'candidate' && selectedRecipient.veer_score > 90 && !isMe && <ShieldCheck size={12} color="#1F3A2E" />}
                        <span className="msg-time-stamp">• {timeString}</span>
                      </div>
                      
                      {msg.content && <p className="msg-text-paragraph">{msg.content}</p>}

                      {/* Display image attachments */}
                      {msg.file_url && msg.file_type?.startsWith('image/') && (
                        <div style={{ marginTop: '0.5rem', maxWidth: '250px' }}>
                          <a href={msg.file_url} target="_blank" rel="noopener noreferrer">
                            <img src={msg.file_url} alt="Attachment" style={{ width: '100%', borderRadius: '12px', border: '1px solid var(--c-line-2, #e2e8f0)', boxShadow: '0 4px 12px rgba(0,0,0,0.03)' }} />
                          </a>
                        </div>
                      )}

                      {/* Display PDF attachments */}
                      {msg.file_url && msg.file_type === 'application/pdf' && (
                        <div style={{ marginTop: '0.5rem' }}>
                          <a href={msg.file_url} target="_blank" rel="noopener noreferrer" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'var(--c-bg-1, #f8fafc)', border: '1px solid var(--c-line-2, #e2e8f0)', padding: '0.5rem 0.75rem', borderRadius: '8px', textDecoration: 'none', color: 'var(--c-ink-1, #0f172a)', width: 'fit-content' }}>
                            <FileText size={16} color="var(--ios-olive)" />
                            <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>{msg.file_name || 'View PDF document'}</span>
                            <ExternalLink size={12} color="#64748b" />
                          </a>
                        </div>
                      )}

                      {/* Display other attachments */}
                      {msg.file_url && !msg.file_type?.startsWith('image/') && msg.file_type !== 'application/pdf' && (
                        <div style={{ marginTop: '0.5rem' }}>
                          <a href={msg.file_url} target="_blank" rel="noopener noreferrer" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'var(--c-bg-1, #f8fafc)', border: '1px solid var(--c-line-2, #e2e8f0)', padding: '0.5rem 0.75rem', borderRadius: '8px', textDecoration: 'none', color: 'var(--c-ink-1, #0f172a)', width: 'fit-content' }}>
                            <Paperclip size={16} color="#64748b" />
                            <span style={{ fontSize: '0.8rem', fontWeight: 600 }}>{msg.file_name || 'Download file'}</span>
                            <ExternalLink size={12} color="#64748b" />
                          </a>
                        </div>
                      )}

                      {/* URL Link Previews */}
                      {msg.content && renderLinkPreview(msg.content)}
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {/* LinkedIn Quick suggestion chips menu */}
            <div className="suggestion-chips-row">
              {["Exactly", "Agreed", "Thanks for sharing"].map((chipText, index) => (
                <button 
                  key={index} 
                  className="suggestion-reply-chip"
                  onClick={() => handleSendMessage(chipText)}
                >
                  {chipText}
                </button>
              ))}
            </div>

            {/* Attachment preview panel */}
            {attachedFile && (
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.5rem 1rem', background: 'var(--c-bg-1, #f8fafc)', borderTop: '1px solid var(--c-line-2, #e2e8f0)', borderBottom: '1px solid var(--c-line-2, #e2e8f0)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Paperclip size={16} color="var(--ios-olive)" />
                  <span style={{ fontSize: '0.85rem', color: 'var(--c-ink-1, #0f172a)', fontWeight: 600 }}>
                    {attachedFile.name}
                  </span>
                  <span style={{ fontSize: '0.75rem', color: 'var(--c-ink-4, #64748b)' }}>
                    (Ready to send)
                  </span>
                </div>
                <button type="button" onClick={() => setAttachedFile(null)} style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: '0.8rem', fontWeight: 700 }}>
                  Remove
                </button>
              </div>
            )}

            {uploadingFile && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 1rem', background: 'var(--c-bg-1, #f8fafc)', borderTop: '1px solid var(--c-line-2, #e2e8f0)', borderBottom: '1px solid var(--c-line-2, #e2e8f0)' }}>
                <RefreshCw size={14} className="animate-spin" color="var(--ios-olive)" />
                <span style={{ fontSize: '0.8rem', color: 'var(--c-ink-4, #64748b)' }}>Uploading file attachment...</span>
              </div>
            )}

            {/* Hidden Input Files */}
            <input 
              type="file" 
              ref={fileInputRef} 
              onChange={handleFileUpload} 
              style={{ display: 'none' }} 
            />
            <input 
              type="file" 
              accept="image/*" 
              ref={imageInputRef} 
              onChange={handleFileUpload} 
              style={{ display: 'none' }} 
            />

            {!canMessage ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', padding: '2rem 1.5rem', background: 'var(--c-bg-1, #f8fafc)', borderTop: '1px solid var(--c-line-2, #e2e8f0)', textAlign: 'center' }}>
                <ShieldCheck size={36} color="var(--ios-olive)" style={{ marginBottom: '0.5rem', opacity: 0.8 }} />
                <h4 style={{ margin: 0, fontSize: '0.95rem', fontWeight: 800, color: 'var(--c-green, #1F3A2E)' }}>Connection Request Required</h4>
                <p style={{ margin: '0.25rem 0 1.25rem 0', fontSize: '0.8rem', color: 'var(--c-ink-4, #64748b)', maxWidth: '400px', lineHeight: 1.4 }}>
                  You are not connected with {selectedRecipient.full_name} yet. You can only send 1 introductory message before they accept your connection request.
                </p>
                <Link to="/network" className="btn-primary ios-pill" style={{ textDecoration: 'none', padding: '0.55rem 1.5rem', fontSize: '0.85rem' }}>
                  Manage Network
                </Link>
              </div>
            ) : (
              /* Input Action Panel */
              <form onSubmit={(e) => { e.preventDefault(); handleSendMessage(); }} className="chat-input-form-bar">
                <div className="input-textarea-wrapper">
                  <textarea 
                    placeholder="Write a message..."
                    value={inputText}
                    onChange={e => setInputText(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendMessage();
                      }
                    }}
                    className="chat-keyboard-textarea"
                    rows="2"
                  />
                </div>

                {/* Footer toolbar actions menu */}
                <div className="input-toolbar-menu">
                  <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                    <button type="button" onClick={() => imageInputRef.current?.click()} className="toolbar-btn" title="Add Image attachment"><Image size={18} /></button>
                    <button type="button" onClick={() => fileInputRef.current?.click()} className="toolbar-btn" title="Add Documents attachment"><Paperclip size={18} /></button>
                  </div>

                  <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                    <span className="press-enter-hint">Press Enter to Send</span>
                    <button type="submit" className="toolbar-btn"><Send size={18} color="var(--ios-olive)" /></button>
                  </div>
                </div>
              </form>
            )}
          </>
        ) : (
          <div className="no-chat-selected-wrapper plain-message-empty-state">
            <span className="plain-empty-icon"><MessageSquare size={28} /></span>
            <span className="plain-empty-eyebrow">VeerNXT Messaging</span>
            <h3>Start a conversation</h3>
            <p>Select a conversation on the left, or build your network to connect with veterans, mentors and recruiters.</p>
            <Link to={isEmployer ? '/find-candidates' : '/network'} className="plain-empty-cta">
              <Users size={16} /> Find contacts
            </Link>
          </div>
        )}
      </div>

      <aside className="messaging-insights-panel" aria-label="Messaging tools">
        {selectedRecipient ? (
          <>
            <section className="message-contact-card">
              <div className="insights-heading-row">
                <h3>Contact info</h3>
                <MoreHorizontal size={18} />
              </div>
              <div className="insights-contact-avatar">{getInitials(selectedRecipient.full_name)}</div>
              <h4>{selectedRecipient.full_name}</h4>
              <p>{selectedRecipient.headline || 'VeerNXT member'}</p>
              <span className="insights-role-label">{selectedRecipient.role === 'employer' ? 'Recruiter' : 'Veteran'}</span>
              <Link to="/network" className="insights-primary-link">View network <ChevronRight size={15} /></Link>
            </section>
            <section className="message-action-card">
              <h3>Quick actions</h3>
              <Link to="/network"><Users size={17} /> Manage network <ChevronRight size={15} /></Link>
              <Link to="/jobs"><Briefcase size={17} /> Explore opportunities <ChevronRight size={15} /></Link>
            </section>
          </>
        ) : (
          <section className="message-action-card message-action-card-empty">
            <h3>More than messages</h3>
            <p>Professional conversations can lead to stronger opportunities.</p>
            <Link to={isEmployer ? '/find-candidates' : '/network'}><Users size={17} /> Find contacts <ChevronRight size={15} /></Link>
            <Link to="/jobs"><Briefcase size={17} /> Explore opportunities <ChevronRight size={15} /></Link>
          </section>
        )}
        <section className="message-tips-card">
          <h3><ShieldCheck size={17} /> Messaging tips</h3>
          <p>Be professional, concise and clear about why you are reaching out.</p>
        </section>
      </aside>

      <style dangerouslySetInnerHTML={{ __html: `
        .messaging-workspace-container {
          display: grid;
          grid-template-columns: 320px minmax(0, 1fr) 260px;
          height: calc(100vh - 120px);
          width: calc(100% - clamp(2.5rem, 6vw, 5rem));
          max-width: 1800px;
          margin: 2rem auto;
          background: var(--c-bg-0, #ffffff);
          border-radius: 14px;
          border: 1px solid var(--c-line-2, #e2e8f0);
          overflow: hidden;
          box-shadow: var(--shadow-ios);
        }
        .conversations-sidebar-panel {
          border-right: 1px solid var(--c-line-2, #e2e8f0);
          display: flex;
          flex-direction: column;
          background: var(--c-bg-0, white);
          overflow: hidden;
        }
        .sidebar-top-branding {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 1.25rem 1.25rem 0.5rem 1.25rem;
        }
        .brand-title {
          font-size: 1.1rem;
          font-weight: 850;
          color: var(--c-ink-1, #0f172a);
        }
        .small-action-btn {
          background: none;
          border: none;
          color: var(--c-ink-4, #64748b);
          cursor: pointer;
          padding: 4px;
          border-radius: 6px;
          transition: background 0.2s;
        }
        .small-action-btn:hover {
          background: var(--c-bg-2, #f1f5f9);
        }
        .msg-invites-card { margin: 0.5rem 1rem 0.25rem; padding: 0.85rem; border-radius: 12px; background: var(--c-tint-amber, #fffbeb); border: 1px solid var(--c-line-2, #fde68a); }
        .msg-invites-top { display: flex; align-items: center; gap: 0.55rem; margin-bottom: 0.55rem; }
        .msg-invites-icon { width: 34px; height: 34px; border-radius: 8px; background: var(--c-bg-0, #fff); color: var(--c-amber, #d97706); border: 1px solid var(--c-line-2, #fde68a); display: inline-flex; align-items: center; justify-content: center; }
        .msg-invites-eyebrow { font-size: 0.68rem; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: var(--c-amber, #b45309); margin-right: auto; }
        .msg-invites-count { padding: 0.15rem 0.5rem; border-radius: 6px; background: #f59e0b; color: #1c1917; font-size: 0.68rem; font-weight: 800; }
        .msg-invites-heading { margin: 0; font-size: 0.95rem; font-weight: 800; color: var(--c-ink-1, #0f172a); line-height: 1.3; }
        .msg-invites-sub { margin: 0.2rem 0 0.7rem; font-size: 0.78rem; color: var(--c-ink-4, #64748b); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .msg-invites-actions { display: flex; gap: 0.5rem; }
        .msg-invites-actions button { min-height: 38px; border-radius: 8px; font-size: 0.82rem; font-weight: 700; cursor: pointer; font-family: inherit; }
        .msg-invites-actions .msg-invite-accept { flex: 1; }
        .msg-invite-review { padding: 0 1rem; background: var(--c-bg-0, #fff); color: var(--c-ink-2, #334155); border: 1px solid var(--c-line-3, #cbd5e1); }
        .msg-invites-actions button:disabled { opacity: 0.6; cursor: default; }
        .msg-invites-list { list-style: none; margin: 0.7rem 0 0; padding: 0; display: flex; flex-direction: column; gap: 0.5rem; max-height: 220px; overflow-y: auto; }
        .msg-invite-row { display: grid; grid-template-columns: 34px minmax(0, 1fr); gap: 0.2rem 0.6rem; align-items: center; background: var(--c-bg-0, #fff); border: 1px solid var(--c-line-2, #e2e8f0); border-radius: 10px; padding: 0.55rem; }
        .msg-invite-avatar { width: 34px; height: 34px; border-radius: 50%; background: var(--c-bg-2, #f1f5f9); color: var(--c-green, #1f3a2e); display: flex; align-items: center; justify-content: center; font-size: 0.75rem; font-weight: 800; border: 1px solid var(--c-line-3, #cbd5e1); }
        .msg-invite-text { display: flex; flex-direction: column; min-width: 0; }
        .msg-invite-text strong { font-size: 0.82rem; color: var(--c-ink-1, #0f172a); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .msg-invite-text span { font-size: 0.72rem; color: var(--c-ink-4, #64748b); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .msg-invite-actions { grid-column: 1 / -1; display: flex; gap: 0.4rem; }
        .msg-invite-actions button { flex: 1; min-height: 34px; border-radius: 8px; font-size: 0.78rem; font-weight: 700; cursor: pointer; font-family: inherit; }
        .msg-invite-accept { background: var(--ios-olive-fill, #1f3a2e); color: #fff; border: none; }
        .msg-invite-ignore { background: var(--c-bg-0, #fff); color: var(--c-ink-3, #475569); border: 1px solid var(--c-line-3, #cbd5e1); }
        .msg-invite-actions button:disabled { opacity: 0.6; cursor: default; }
        .sidebar-search-box {
          padding: 0.5rem 1.25rem;
          position: relative;
        }
        .search-icon-inside {
          position: absolute;
          left: 2rem;
          top: 50%;
          transform: translateY(-50%);
          color: var(--c-ink-4, #64748b);
        }
        .sidebar-search-input {
          width: 100%;
          background: var(--c-tint-blue, #edf3f8);
          border: none;
          padding: 0.55rem 1rem 0.55rem 2.5rem;
          border-radius: 6px;
          font-size: 0.82rem;
          font-family: inherit;
        }
        .sidebar-search-input:focus {
          outline: none;
        }
        .category-toggles-bar {
          display: flex;
          flex-wrap: wrap;
          gap: 0.35rem;
          padding: 0.75rem 1.25rem;
          border-bottom: 1px solid var(--c-line-1, #f1f5f9);
        }
        .category-toggles-bar::-webkit-scrollbar {
          display: none;
        }
        .category-toggle-chip {
          background: var(--c-bg-0, white);
          border: 1px solid var(--c-line-3, #cbd5e1);
          color: var(--c-ink-3, #475569);
          font-weight: 700;
          font-size: 0.75rem;
          padding: 0.3rem 0.75rem;
          border-radius: 99px;
          cursor: pointer;
          white-space: nowrap;
          display: inline-flex;
          align-items: center;
        }
        .category-toggle-chip.active {
          background: #1F3A2E; /* VeerNXT Brand Olive Green */
          color: white;
          border-color: #1F3A2E;
        }
        
        .conversations-feed-list {
          flex: 1;
          overflow-y: auto;
        }
        .conversation-partner-item {
          display: flex;
          align-items: center;
          gap: 0.75rem;
          padding: 1rem 1.25rem;
          cursor: pointer;
          border-bottom: 1px solid var(--c-line-1, #f1f5f9);
          transition: all 0.2s;
          position: relative;
          text-align: left;
        }
        .conversation-partner-item:hover {
          background: var(--c-bg-1, #f8fafc);
        }
        .conversation-partner-item.active {
          background: var(--c-tint-green, #eef2eb);
          border-left: 4px solid #1F3A2E;
        }
        .partner-avatar-wrapper {
          position: relative;
          flex-shrink: 0;
        }
        .partner-avatar {
          width: 44px;
          height: 44px;
          border-radius: 50%;
          background: var(--c-bg-2, #f1f5f9);
          color: var(--c-green, #1F3A2E);
          display: flex;
          align-items: center;
          justify-content: center;
          font-weight: 800;
          font-size: 0.95rem;
          border: 1px solid var(--c-line-3, #cbd5e1);
        }
        .partner-details {
          flex: 1;
          min-width: 0;
        }
        .partner-name {
          font-weight: 750;
          font-size: 0.88rem;
          color: var(--c-ink-1, #0f172a);
        }
        .partner-date-tag {
          font-size: 0.72rem;
          color: var(--c-ink-4, #64748b);
          font-weight: 550;
        }
        .partner-snippet {
          font-size: 0.78rem;
          color: var(--c-ink-4, #64748b);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          margin-top: 0.2rem;
          font-weight: 550;
        }
        
        .dialogue-chat-panel {
          flex: 1;
          display: flex;
          flex-direction: column;
          background: var(--c-bg-0, white);
          overflow: hidden;
        }
        .chat-header-bar {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 1rem 1.5rem;
          border-bottom: 1px solid var(--c-line-2, #e2e8f0);
          background: var(--c-bg-0, white);
          z-index: 10;
        }
        .partner-header-title {
          font-size: 0.95rem;
          margin: 0;
          font-weight: 850;
          color: var(--c-ink-1, #0f172a);
        }
        .back-to-list-btn {
          display: none;
          background: none;
          border: none;
          color: var(--c-ink-1, #0f172a);
          cursor: pointer;
          padding: 0.4rem;
          margin: -0.4rem;
          border-radius: 8px;
          align-items: center;
          justify-content: center;
        }
        .back-to-list-btn:hover {
          background: var(--c-bg-2, #f1f5f9);
        }
        .partner-header-subtitle {
          font-size: 0.72rem;
          color: var(--c-ink-4, #64748b);
        }
        .header-actions-row {
          display: flex;
          gap: 0.5rem;
        }
        .icon-action-btn {
          background: none;
          border: none;
          color: var(--c-ink-4, #64748b);
          padding: 0.4rem;
          cursor: pointer;
          border-radius: 8px;
        }
        .icon-action-btn:hover {
          background: var(--c-bg-2, #f1f5f9);
          color: var(--c-ink-1, #0f172a);
        }
        
        .chat-history-container {
          flex: 1;
          overflow-y: auto;
          padding: 1.5rem;
          background: var(--c-bg-0, white);
          display: flex;
          flex-direction: column;
          gap: 1.5rem;
        }
        .message-bubble-wrapper {
          display: flex;
          align-items: start;
          gap: 0.75rem;
          max-width: 85%;
          text-align: left;
        }
        .message-bubble-wrapper.sent {
          align-self: flex-end;
          flex-direction: row-reverse;
        }
        .bubble-avatar-small {
          width: 34px;
          height: 34px;
          border-radius: 50%;
          background: var(--c-bg-2, #f1f5f9);
          color: var(--c-green, #1F3A2E);
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 0.78rem;
          font-weight: 800;
          flex-shrink: 0;
          border: 1px solid var(--c-line-3, #cbd5e1);
        }
        .message-content-block {
          flex: 1;
        }
        .message-meta-row {
          display: flex;
          align-items: center;
          gap: 0.25rem;
          margin-bottom: 0.25rem;
        }
        .sender-name-bold {
          font-size: 0.85rem;
          font-weight: 800;
          color: var(--c-ink-1, #0f172a);
        }
        .msg-time-stamp {
          font-size: 0.72rem;
          color: var(--c-ink-4, #64748b);
          font-weight: 550;
        }
        .msg-text-paragraph {
          font-size: 0.88rem;
          color: var(--c-ink-2, #334155);
          line-height: 1.5;
        }
        
        .suggestion-chips-row {
          display: flex;
          gap: 0.5rem;
          padding: 0.75rem 1.5rem;
          border-top: 1px solid var(--c-line-1, #f1f5f9);
          flex-wrap: wrap;
        }
        .suggestion-reply-chip {
          background: var(--c-bg-0, white);
          border: 1px solid #1F3A2E;
          color: var(--c-green, #1F3A2E);
          font-weight: 700;
          font-size: 0.8rem;
          padding: 0.4rem 1.25rem;
          border-radius: 99px;
          cursor: pointer;
          transition: background 0.2s;
        }
        .suggestion-reply-chip:hover {
          background: rgba(31, 58, 46, 0.05);
        }
        
        .chat-input-form-bar {
          display: flex;
          flex-direction: column;
          background: var(--c-bg-0, white);
          border-top: 1px solid var(--c-line-2, #e2e8f0);
          padding: 1rem;
        }
        .input-textarea-wrapper {
          width: 100%;
        }
        .chat-keyboard-textarea {
          width: 100%;
          border: none;
          resize: none;
          font-size: 0.88rem;
          font-family: inherit;
          padding: 0.5rem;
        }
        .chat-keyboard-textarea:focus {
          outline: none;
        }
        .input-toolbar-menu {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-top: 0.5rem;
          border-top: 1px solid var(--c-line-1, #f1f5f9);
          padding-top: 0.75rem;
        }
        .toolbar-btn {
          background: none;
          border: none;
          color: var(--c-ink-4, #64748b);
          cursor: pointer;
          padding: 4px;
          border-radius: 6px;
          display: flex;
          align-items: center;
          transition: background 0.2s, color 0.2s;
        }
        .toolbar-btn:hover {
          background: var(--c-bg-2, #f1f5f9);
          color: var(--c-ink-1, #0f172a);
        }
        .press-enter-hint {
          font-size: 0.72rem;
          color: var(--c-ink-5, #94a3b8);
          font-weight: 550;
        }
        
        .no-chat-selected-wrapper {
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          flex: 1;
          color: var(--c-ink-4, #64748b);
        }
        .plain-message-empty-state {
          padding: 2rem;
          text-align: center;
          background: var(--c-bg-0, #ffffff);
        }
        .plain-empty-icon {
          width: 54px; height: 54px; border-radius: 12px; display: flex; align-items: center; justify-content: center;
          color: var(--c-green, #466931); background: var(--c-tint-green, #edf4e9); margin-bottom: 0.9rem;
        }
        .plain-empty-eyebrow { font-size: 0.68rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.1em; color: #65805a; }
        .plain-message-empty-state h3 { margin: 0.35rem 0; color: var(--c-ink-1, #0f172a); font-size: 1.35rem; }
        .plain-message-empty-state p { max-width: 380px; margin: 0 0 1rem; font-size: 0.86rem; line-height: 1.5; }
        .plain-empty-cta {
          display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.7rem 1rem; border-radius: 8px;
          background: #315e27; color: #fff; text-decoration: none; font-size: 0.82rem; font-weight: 700;
        }

        .no-contacts-empty-state {
          display: flex;
          flex-direction: column;
          align-items: center;
          text-align: center;
          gap: 0.5rem;
          padding: 3rem 1.5rem;
          color: var(--c-ink-4, #64748b);
        }
        .no-contacts-empty-state h4 {
          margin: 0.25rem 0 0;
          font-size: 0.95rem;
          font-weight: 800;
          color: var(--c-ink-1, #0f172a);
        }
        .no-contacts-empty-state p {
          margin: 0;
          font-size: 0.82rem;
          line-height: 1.5;
          max-width: 260px;
        }
        .find-contacts-btn {
          text-decoration: none;
          display: inline-flex;
          align-items: center;
          gap: 0.4rem;
          margin-top: 0.5rem;
          padding: 0.65rem 1.25rem;
          font-size: 0.85rem;
        }

        @media (max-width: 1200px) {
          .messaging-workspace-container { grid-template-columns: 320px minmax(0, 1fr); }
          .messaging-insights-panel { display: none; }
        }

        /* Mobile: master-detail — one pane fills the screen at a time,
           switched by the mobile-list/mobile-chat class on the
           container (set from mobileView state). Desktop is untouched;
           both panes always render side by side above this breakpoint. */
        @media (max-width: 768px) {
          /* Without a bounded height here, .dialogue-chat-panel (flex:1)
             has nothing to flex against, so .chat-history-container never
             gets its own scroll region — it just grows to fit every
             message instead, pushing the compose box and even the chat
             header off screen on any real conversation. 107px is this
             app's global sticky header (Header.jsx, measured); 64px is the
             fixed mobile bottom nav's reserved body padding
             (BottomNav.jsx) -- together they're what's left of 100dvh once
             both chrome bars are accounted for. 100vh first as a fallback
             for browsers without dvh support. */
          .messaging-workspace-container {
            grid-template-columns: 1fr;
            /* Without an explicit row track, the grid's implicit row stays
               auto-sized (content-driven) even with a bounded container
               height, so the visible pane never actually stretches to fill
               it -- minmax(0, 1fr) is what lets .dialogue-chat-panel's own
               overflow:hidden/flex children create a real internal scroll
               region instead of growing past the viewport. */
            grid-template-rows: minmax(0, 1fr);
            height: calc(100vh - 171px);
            height: calc(100dvh - 171px);
            min-height: 420px;
            margin: 0;
            /* Override the desktop card width (100% minus side gutters).
               A phone conversation list should own the entire available
               content width, just like WhatsApp, rather than exposing the
               page background beside it. */
            width: 100%;
            border-radius: 0;
            border: none;
            box-shadow: none;
            max-width: 100%;
            background: var(--c-bg-0, #fff);
          }
          .conversations-sidebar-panel,
          .dialogue-chat-panel { min-height: 0; }
          .messaging-insights-panel { display: none; }
          .conversations-sidebar-panel { border-right: none; width: 100%; background: var(--c-bg-0, #fff); }
          .sidebar-top-branding { padding: 0.9rem 1rem 0.45rem; }
          .brand-title { font-size: 1.05rem; }
          .sidebar-search-box { padding: 0.45rem 1rem; }
          .search-icon-inside { left: 1.7rem; }
          .sidebar-search-input { padding-block: 0.7rem; border-radius: 10px; }
          .category-toggles-bar { padding: 0.65rem 1rem; gap: 0.45rem; background: var(--c-bg-0, #fff); }
          .conversation-partner-item {
            padding: 0.8rem 1rem;
            gap: 0.65rem;
            background: var(--c-bg-0, #fff);
          }
          .conversation-partner-item.active { border-left-width: 3px; }
          .partner-avatar { width: 42px; height: 42px; }
          .partner-name { font-size: 0.86rem; }
          .partner-snippet { max-width: none !important; font-size: 0.75rem; }

          .chat-header-bar { padding: 0.75rem 1rem; min-height: 56px; }
          .partner-header-title {
            max-width: calc(100vw - 145px);
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }
          .header-actions-row { gap: 0.1rem; }
          .chat-history-container { padding: 1rem; gap: 0.9rem; background: var(--c-bg-1, #f8fafc); }
          .message-bubble-wrapper { max-width: 94%; gap: 0.45rem; }
          .bubble-avatar-small { width: 28px; height: 28px; font-size: 0.68rem; }
          .message-meta-row { flex-wrap: wrap; margin-bottom: 0.15rem; }
          .sender-name-bold { font-size: 0.78rem; }
          .msg-time-stamp { font-size: 0.66rem; }
          .msg-text-paragraph {
            margin: 0;
            padding: 0.7rem 0.8rem;
            border-radius: 12px;
            background: var(--c-bg-0, #fff);
            border: 1px solid var(--c-line-2, #e2e8f0);
            font-size: 0.84rem;
            line-height: 1.45;
            overflow-wrap: anywhere;
          }
          .message-bubble-wrapper.sent .msg-text-paragraph {
            background: var(--c-tint-green, #e8f0e4);
            border-color: #d4e2cd;
          }
          .suggestion-chips-row {
            flex-wrap: nowrap;
            overflow-x: auto;
            padding: 0.6rem 1rem;
            gap: 0.45rem;
            scrollbar-width: none;
            background: var(--c-bg-0, #fff);
          }
          .suggestion-chips-row::-webkit-scrollbar { display: none; }
          .suggestion-reply-chip { flex: 0 0 auto; padding: 0.38rem 0.75rem; font-size: 0.74rem; }
          .chat-input-form-bar { padding: 0.65rem 0.85rem calc(0.65rem + env(safe-area-inset-bottom, 0px)); }
          .chat-keyboard-textarea { min-height: 42px; padding: 0.4rem 0; font-size: 0.84rem; }
          .input-toolbar-menu { margin-top: 0.25rem; padding-top: 0.35rem; }
          .press-enter-hint { display: none; }
          .plain-message-empty-state { padding: 1.5rem; }
          .plain-message-empty-state h3 { font-size: 1.15rem; }
          .mobile-list .dialogue-chat-panel {
            display: none;
          }
          .mobile-chat .conversations-sidebar-panel {
            display: none;
          }
          .back-to-list-btn {
            display: flex;
          }
          .conversation-partner-item { min-height: 58px; }
          .small-action-btn,
          .icon-action-btn,
          .toolbar-btn {
            min-width: 44px;
            min-height: 44px;
            display: flex;
            align-items: center;
            justify-content: center;
          }
          .category-toggle-chip {
            min-height: 36px;
          }
        }
        .messaging-insights-panel {
          padding: 0.9rem;
          border-left: 1px solid var(--c-line-2, #e2e8f0);
          background: var(--c-bg-1, #fbfcfb);
          overflow-y: auto;
        }
        .message-contact-card,
        .message-action-card,
        .message-tips-card {
          background: var(--c-bg-0, #fff);
          border: 1px solid var(--c-line-2, #e2e8f0);
          border-radius: 12px;
          padding: 1rem;
          margin-bottom: 0.75rem;
        }
        .insights-heading-row { display: flex; align-items: center; justify-content: space-between; color: var(--c-ink-4, #64748b); }
        .insights-heading-row h3,
        .message-action-card h3,
        .message-tips-card h3 { margin: 0; font-size: 0.88rem; color: var(--c-ink-1, #0f172a); font-weight: 800; }
        .insights-contact-avatar {
          width: 56px; height: 56px; border-radius: 50%; margin: 1rem auto 0.65rem;
          display: flex; align-items: center; justify-content: center; background: var(--c-tint-green, #edf4e9);
          border: 1px solid #d5e5cc; color: var(--c-green, #315e27); font-weight: 800;
        }
        .message-contact-card h4 { margin: 0; font-size: 0.9rem; text-align: center; color: var(--c-ink-1, #0f172a); }
        .message-contact-card p { margin: 0.3rem 0 0.65rem; font-size: 0.75rem; text-align: center; color: var(--c-ink-4, #64748b); line-height: 1.4; }
        .insights-role-label { display: block; text-align: center; font-size: 0.68rem; color: var(--c-green, #466931); font-weight: 800; text-transform: uppercase; }
        .insights-primary-link {
          display: flex; align-items: center; justify-content: center; gap: 0.35rem; margin-top: 0.9rem;
          padding: 0.6rem; border-radius: 8px; background: #315e27; color: #fff; font-size: 0.78rem; font-weight: 700; text-decoration: none;
        }
        .message-action-card { display: flex; flex-direction: column; gap: 0.15rem; }
        .message-action-card h3 { margin-bottom: 0.45rem; }
        .message-action-card p, .message-tips-card p { margin: 0 0 0.55rem; font-size: 0.76rem; line-height: 1.45; color: var(--c-ink-4, #64748b); }
        .message-action-card a {
          display: flex; align-items: center; gap: 0.55rem; padding: 0.6rem 0; text-decoration: none;
          color: var(--c-ink-2, #334155); font-size: 0.78rem; font-weight: 650; border-top: 1px solid var(--c-line-1, #f1f5f9);
        }
        .message-action-card a svg:last-child { margin-left: auto; }
        .message-action-card a svg:first-child, .message-tips-card h3 svg { color: var(--c-green, #466931); }
        .message-tips-card { background: var(--c-tint-green, #f7faf5); border-color: #dce8d7; }
        .message-tips-card h3 { display: flex; align-items: center; gap: 0.4rem; margin-bottom: 0.5rem; }
        @media (max-width: 380px) {
          .messaging-workspace-container { height: calc(100dvh - 154px); min-height: 360px; }
          .icon-action-btn:last-child { display: none; }
          .chat-history-container { padding: 0.75rem; }
          .message-bubble-wrapper { max-width: 97%; }
        }
      `}} />
    </div>
  );
};

export default MessagingWorkspace;
