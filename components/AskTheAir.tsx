import React, { useState, useRef, useEffect } from 'react';
import {
  View, Text, Pressable, TextInput, ScrollView, ActivityIndicator,
  KeyboardAvoidingView, Platform, Dimensions, Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ENDPOINTS } from '../constants/API';
import { cachedFetch, freshnessLabel } from '../constants/cache';

type Citation = { id: string; title: string; source: string; score: number };

type Msg = {
  role: 'user' | 'assistant';
  text: string;
  source?: string;
  model?: string;
  ts: number;
  cached?: boolean;
  citations?: Citation[];
};

const SUGGESTIONS = [
  { q: 'Should I go for a run today?',     icon: 'fitness' },
  { q: 'Safe to open the windows?',        icon: 'home' },
  { q: 'Best time to step outside?',       icon: 'sunny' },
  { q: 'Why is the air bad right now?',    icon: 'help-circle' },
  { q: 'Is it OK for kids to play outside?', icon: 'people' },
  { q: 'Do I need an N95 mask?',           icon: 'shield-checkmark' },
];

const HISTORY_KEY = 'ask_chat_history_v1';
const MAX_HISTORY_MSGS = 30;

type Props = {
  lat: number | null;
  lon: number | null;
  city: string;
};

export default function AskTheAir({ lat, lon, city }: Props) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [thinkingMs, setThinkingMs] = useState(0);
  const [profile, setProfile] = useState('general');
  const [dims, setDims] = useState(() => Dimensions.get('window'));
  const scrollRef = useRef<ScrollView>(null);
  const thinkTimerRef = useRef<any>(null);

  // Re-measure on rotation / window resize so the panel stays sane
  useEffect(() => {
    const sub = Dimensions.addEventListener('change', ({ window }) => setDims(window));
    return () => sub?.remove?.();
  }, []);

  // Phone-first sizing. Anchor the panel with top + bottom (no fixed height)
  // so it can never overflow either edge — the system computes the height
  // from the available space.
  const PANEL_WIDTH = dims.width - 12;
  const PANEL_TOP = 70;     // safe clearance from status bar / notch / dim area
  const PANEL_BOTTOM = 6;   // sits just above the tab bar

  // Load profile + chat history when the panel opens
  useEffect(() => {
    if (!open) return;
    AsyncStorage.getItem('user_health_profile').then(p => p && setProfile(p));
    AsyncStorage.getItem(HISTORY_KEY).then(raw => {
      if (raw && messages.length === 0) {
        try {
          const saved = JSON.parse(raw) as Msg[];
          if (Array.isArray(saved)) setMessages(saved.slice(-MAX_HISTORY_MSGS));
        } catch {}
      }
    });
  }, [open]);

  // Persist chat history every time it changes
  useEffect(() => {
    if (messages.length === 0) return;
    AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(messages.slice(-MAX_HISTORY_MSGS))).catch(() => {});
  }, [messages]);

  // Tick the "Thinking… Xs" counter while waiting for the LLM
  useEffect(() => {
    if (!loading) {
      if (thinkTimerRef.current) clearInterval(thinkTimerRef.current);
      setThinkingMs(0);
      return;
    }
    const start = Date.now();
    thinkTimerRef.current = setInterval(() => {
      setThinkingMs(Date.now() - start);
    }, 250);
    return () => clearInterval(thinkTimerRef.current);
  }, [loading]);

  const send = async (q: string) => {
    if (!q.trim() || loading || !lat || !lon) return;
    const userMsg: Msg = { role: 'user', text: q.trim(), ts: Date.now() };
    setMessages(prev => [...prev, userMsg]);
    setInput('');
    setLoading(true);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 30);

    const url = `${ENDPOINTS.ASK}?lat=${lat}&lon=${lon}&q=${encodeURIComponent(q)}&profile=${profile}`;
    const cacheKey = `ask::${profile}::${q.trim().toLowerCase()}::${Math.round(lat * 100)}::${Math.round(lon * 100)}`;
    const result = await cachedFetch<{ answer: string; source: string; model: string; citations?: Citation[] }>(url, { cacheKey });

    if (!result) {
      setMessages(prev => [...prev, {
        role: 'assistant',
        text: "Couldn't reach the assistant and no cached answer is saved. Make sure the backend and Ollama are running.",
        source: 'error',
        ts: Date.now(),
      }]);
    } else {
      setMessages(prev => [...prev, {
        role: 'assistant',
        text: result.data.answer,
        source: result.data.source,
        model: result.data.model,
        cached: result.fromCache,
        ts: result.ts,
        citations: result.data.citations || [],
      }]);
    }
    setLoading(false);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60);
  };

  const clearHistory = () => {
    Alert.alert(
      'Clear chat?',
      'This removes all messages from this conversation. Cached replies stay in offline storage.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Clear',
          style: 'destructive',
          onPress: () => {
            setMessages([]);
            AsyncStorage.removeItem(HISTORY_KEY).catch(() => {});
          },
        },
      ],
    );
  };

  const sourceLabel = (m: Msg) => {
    if (m.source === 'ollama') return `via ${m.model}`;
    if (m.source === 'guardrail') return 'on-topic guard';
    if (m.source === 'fallback') return 'rule-based fallback';
    return 'error';
  };

  const sourceIcon = (m: Msg): any => {
    if (m.source === 'ollama') return 'flash';
    if (m.source === 'guardrail') return 'shield-checkmark';
    if (m.source === 'fallback') return 'flash-off';
    return 'alert-circle';
  };

  const thinkingSec = Math.round(thinkingMs / 1000);

  return (
    <>
      {/* Floating action button — only visible when panel is closed */}
      {!open && (
        <Pressable
          onPress={() => setOpen(true)}
          style={{
            position: 'absolute',
            right: 18,
            bottom: 24,
            width: 60,
            height: 60,
            borderRadius: 30,
            backgroundColor: '#7C3AED',
            alignItems: 'center',
            justifyContent: 'center',
            shadowColor: '#7C3AED',
            shadowOffset: { width: 0, height: 6 },
            shadowOpacity: 0.5,
            shadowRadius: 12,
            elevation: 8,
          }}
        >
          <Ionicons name="sparkles" size={26} color="#fff" />
        </Pressable>
      )}

      {/* Bottom-sheet style chat panel */}
      {open && (
        <>
          {/* Dim backdrop — tap to close */}
          <Pressable
            onPress={() => setOpen(false)}
            style={{
              position: 'absolute',
              top: 0, left: 0, right: 0, bottom: 0,
              backgroundColor: 'rgba(0,0,0,0.55)',
            }}
          />

          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 24}
            style={{
              position: 'absolute',
              top: PANEL_TOP,
              bottom: PANEL_BOTTOM,
              left: 6,
              width: PANEL_WIDTH,
              borderRadius: 24,
              overflow: 'hidden',
              shadowColor: '#000',
              shadowOffset: { width: 0, height: 12 },
              shadowOpacity: 0.55,
              shadowRadius: 24,
              elevation: 20,
            }}
          >
            <LinearGradient
              colors={['#1E1B4B', '#0F172A']}
              style={{
                flex: 1,
                borderRadius: 24,
                borderWidth: 1,
                borderColor: 'rgba(167,139,250,0.25)',
                overflow: 'hidden',
              }}
            >
              {/* Drag handle */}
              <View style={{ alignItems: 'center', paddingTop: 8 }}>
                <View style={{
                  width: 40, height: 4, borderRadius: 2,
                  backgroundColor: 'rgba(255,255,255,0.25)',
                }} />
              </View>

              {/* Header */}
              <View style={{
                paddingHorizontal: 16,
                paddingVertical: 14,
                borderBottomWidth: 1,
                borderColor: 'rgba(255,255,255,0.08)',
                flexDirection: 'row',
                alignItems: 'center',
              }}>
                <View style={{
                  width: 38, height: 38, borderRadius: 12,
                  backgroundColor: 'rgba(124,58,237,0.25)',
                  borderWidth: 1, borderColor: 'rgba(167,139,250,0.4)',
                  alignItems: 'center', justifyContent: 'center',
                }}>
                  <Ionicons name="sparkles" size={20} color="#A78BFA" />
                </View>
                <View style={{ marginLeft: 12, flex: 1 }}>
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 17 }}>Ask the Air</Text>
                  <Text style={{ color: '#94A3B8', fontSize: 11, marginTop: 1 }} numberOfLines={1}>
                    Local LLM · {city || 'your location'} · {profile}
                  </Text>
                </View>
                {messages.length > 0 && (
                  <Pressable
                    onPress={clearHistory}
                    hitSlop={10}
                    style={{
                      padding: 8,
                      minWidth: 40, minHeight: 40,
                      alignItems: 'center', justifyContent: 'center',
                      borderRadius: 10,
                      backgroundColor: 'rgba(255,255,255,0.05)',
                      marginRight: 6,
                    }}
                  >
                    <Ionicons name="trash-outline" size={18} color="#94A3B8" />
                  </Pressable>
                )}
                <Pressable
                  onPress={() => setOpen(false)}
                  hitSlop={12}
                  style={{
                    padding: 8, minWidth: 40, minHeight: 40,
                    alignItems: 'center', justifyContent: 'center',
                    borderRadius: 10,
                    backgroundColor: 'rgba(255,255,255,0.05)',
                  }}
                >
                  <Ionicons name="close" size={22} color="#CBD5E1" />
                </Pressable>
              </View>

              {/* Privacy / offline badge */}
              <View style={{
                marginHorizontal: 12, marginTop: 10,
                paddingHorizontal: 10, paddingVertical: 7, borderRadius: 12,
                backgroundColor: 'rgba(34,197,94,0.10)',
                borderWidth: 1, borderColor: 'rgba(34,197,94,0.25)',
                flexDirection: 'row', alignItems: 'center',
              }}>
                <Ionicons name="shield-checkmark" size={13} color="#86EFAC" />
                <Text style={{ color: '#BBF7D0', fontSize: 11, marginLeft: 6, flex: 1 }}>
                  Local LLM · works offline · no data leaves the network
                </Text>
              </View>

              {/* Chat history */}
              <ScrollView
                ref={scrollRef}
                style={{ flex: 1 }}
                contentContainerStyle={{ padding: 14, paddingBottom: 8 }}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
              >
                {messages.length === 0 && (
                  <View style={{ paddingTop: 6 }}>
                    <Text style={{ color: '#E2E8F0', fontSize: 14, fontWeight: '700', marginBottom: 4 }}>
                      Hi! I'm your air quality assistant.
                    </Text>
                    <Text style={{ color: 'rgba(255,255,255,0.6)', fontSize: 12, marginBottom: 14, lineHeight: 17 }}>
                      Ask me anything about pollution, AQI, weather, or what's safe to do today. I run locally on your laptop — no internet, no API keys.
                    </Text>
                    <Text style={{ color: '#A78BFA', fontSize: 11, marginBottom: 8, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase' }}>
                      Try one
                    </Text>
                    {SUGGESTIONS.map((s, i) => (
                      <Pressable
                        key={i}
                        onPress={() => send(s.q)}
                        style={({ pressed }) => ({
                          backgroundColor: pressed ? 'rgba(167,139,250,0.18)' : 'rgba(255,255,255,0.06)',
                          borderWidth: 1,
                          borderColor: 'rgba(255,255,255,0.10)',
                          paddingHorizontal: 12,
                          paddingVertical: 12,
                          borderRadius: 14,
                          marginBottom: 8,
                          flexDirection: 'row',
                          alignItems: 'center',
                        })}
                      >
                        <View style={{
                          width: 30, height: 30, borderRadius: 10,
                          backgroundColor: 'rgba(167,139,250,0.18)',
                          alignItems: 'center', justifyContent: 'center',
                        }}>
                          <Ionicons name={s.icon as any} size={15} color="#A78BFA" />
                        </View>
                        <Text style={{ color: '#E2E8F0', marginLeft: 10, fontSize: 13, fontWeight: '500', flex: 1 }}>{s.q}</Text>
                        <Ionicons name="arrow-forward" size={14} color="rgba(255,255,255,0.35)" />
                      </Pressable>
                    ))}
                  </View>
                )}

                {messages.map((m, i) => (
                  <View
                    key={i}
                    style={{
                      alignSelf: m.role === 'user' ? 'flex-end' : 'flex-start',
                      maxWidth: '92%',
                      marginBottom: 14,
                    }}
                  >
                    <View
                      style={{
                        backgroundColor: m.role === 'user' ? '#4F46E5' : 'rgba(255,255,255,0.08)',
                        borderWidth: m.role === 'user' ? 0 : 1,
                        borderColor: 'rgba(255,255,255,0.10)',
                        paddingHorizontal: 13,
                        paddingVertical: 10,
                        borderRadius: 18,
                        borderTopRightRadius: m.role === 'user' ? 4 : 18,
                        borderTopLeftRadius: m.role === 'assistant' ? 4 : 18,
                      }}
                    >
                      <Text style={{ color: '#fff', fontSize: 14, lineHeight: 20 }}>{m.text}</Text>
                    </View>
                    {m.role === 'assistant' && (
                      <>
                        {m.citations && m.citations.length > 0 && (
                          <View style={{ marginTop: 8, paddingLeft: 4 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
                              <Ionicons name="library" size={10} color="#A78BFA" />
                              <Text style={{ color: '#A78BFA', fontSize: 10, marginLeft: 4, fontWeight: '700', letterSpacing: 0.5 }}>
                                SOURCES
                              </Text>
                            </View>
                            {m.citations.map((c) => (
                              <View
                                key={c.id}
                                style={{
                                  backgroundColor: 'rgba(167,139,250,0.08)',
                                  borderWidth: 1,
                                  borderColor: 'rgba(167,139,250,0.20)',
                                  borderRadius: 10,
                                  paddingHorizontal: 10,
                                  paddingVertical: 7,
                                  marginBottom: 4,
                                }}
                              >
                                <Text style={{ color: '#E2E8F0', fontSize: 11, fontWeight: '600' }} numberOfLines={2}>
                                  {c.title}
                                </Text>
                                <Text style={{ color: '#94A3B8', fontSize: 10, marginTop: 2 }} numberOfLines={1}>
                                  {c.source} · sim {c.score.toFixed(2)}
                                </Text>
                              </View>
                            ))}
                          </View>
                        )}
                        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4, paddingLeft: 4 }}>
                          <Ionicons name={sourceIcon(m)} size={10} color="#64748B" />
                          <Text style={{ color: '#64748B', fontSize: 10, marginLeft: 4 }}>
                            {sourceLabel(m)}
                            {m.citations && m.citations.length > 0 && ` · RAG (${m.citations.length})`}
                            {m.cached && ` · cached ${freshnessLabel(m.ts)}`}
                          </Text>
                        </View>
                      </>
                    )}
                  </View>
                ))}

                {loading && (
                  <View style={{
                    alignSelf: 'flex-start',
                    flexDirection: 'row',
                    alignItems: 'center',
                    backgroundColor: 'rgba(255,255,255,0.06)',
                    borderWidth: 1,
                    borderColor: 'rgba(255,255,255,0.10)',
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    borderRadius: 18,
                    borderTopLeftRadius: 4,
                  }}>
                    <ActivityIndicator size="small" color="#A78BFA" />
                    <View style={{ marginLeft: 10 }}>
                      <Text style={{ color: '#E2E8F0', fontSize: 12, fontWeight: '600' }}>
                        Thinking… {thinkingSec}s
                      </Text>
                      {thinkingSec >= 4 && (
                        <Text style={{ color: 'rgba(255,255,255,0.4)', fontSize: 10, marginTop: 2 }}>
                          {thinkingSec >= 10 ? 'Warming up the model — first reply takes longer.' : 'Running locally via Ollama…'}
                        </Text>
                      )}
                    </View>
                  </View>
                )}
              </ScrollView>

              {/* Input row */}
              <View style={{
                paddingHorizontal: 12,
                paddingTop: 8,
                paddingBottom: Platform.OS === 'ios' ? 14 : 12,
                borderTopWidth: 1,
                borderColor: 'rgba(255,255,255,0.08)',
                flexDirection: 'row',
                alignItems: 'flex-end',
              }}>
                <TextInput
                  value={input}
                  onChangeText={setInput}
                  placeholder="Ask about the air…"
                  placeholderTextColor="rgba(255,255,255,0.4)"
                  style={{
                    flex: 1,
                    backgroundColor: 'rgba(255,255,255,0.06)',
                    borderWidth: 1,
                    borderColor: 'rgba(255,255,255,0.12)',
                    borderRadius: 16,
                    color: '#fff',
                    paddingHorizontal: 14,
                    paddingVertical: 12,
                    fontSize: 14,
                    maxHeight: 110,
                    minHeight: 44,
                  }}
                  multiline
                  onSubmitEditing={() => send(input)}
                  blurOnSubmit
                  editable={!loading}
                />
                <Pressable
                  onPress={() => send(input)}
                  disabled={loading || !input.trim()}
                  hitSlop={8}
                  style={{
                    marginLeft: 8,
                    width: 44, height: 44, borderRadius: 14,
                    backgroundColor: input.trim() && !loading ? '#7C3AED' : 'rgba(124,58,237,0.3)',
                    alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  <Ionicons name="send" size={18} color="#fff" />
                </Pressable>
              </View>
            </LinearGradient>
          </KeyboardAvoidingView>
        </>
      )}
    </>
  );
}
