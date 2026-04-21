import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Contacts from "expo-contacts";
import * as SMS from "expo-sms";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Ionicons, FontAwesome } from "@expo/vector-icons";

const DEVELOPER_NAME = "المهندس / ماهر العميسي";
const DEVELOPER_WHATSAPP = "967777763642";

async function openDeveloperWhatsApp() {
  const appUrl = `whatsapp://send?phone=${DEVELOPER_WHATSAPP}`;
  const webUrl = `https://wa.me/${DEVELOPER_WHATSAPP}`;
  try {
    const canOpen = await Linking.canOpenURL(appUrl);
    await Linking.openURL(canOpen ? appUrl : webUrl);
  } catch {
    try {
      await Linking.openURL(webUrl);
    } catch {
      Alert.alert("تعذر الفتح", "لم يتم العثور على تطبيق واتساب في جهازك.");
    }
  }
}

const BATCH_SIZE = 800;
const STORAGE_KEY = "bulk_sms_sent_ids_v1";
const COUNTRY_KEY = "bulk_sms_country_v1";

type PhoneContact = {
  id: string;
  name: string;
  phone: string; // normalized: digits only
};

type Country = {
  code: string; // ISO
  name: string;
  flag: string;
  dialCode: string; // e.g. "967"
  mobilePrefixes: string[]; // local mobile prefixes after dial code
};

const COUNTRIES: Country[] = [
  { code: "ALL", name: "كل الدول (بدون تصفية)", flag: "🌍", dialCode: "", mobilePrefixes: [] },
  { code: "YE", name: "اليمن", flag: "🇾🇪", dialCode: "967", mobilePrefixes: ["70", "71", "73", "77", "78"] },
  { code: "SA", name: "السعودية", flag: "🇸🇦", dialCode: "966", mobilePrefixes: ["50", "51", "53", "54", "55", "56", "57", "58", "59"] },
  { code: "AE", name: "الإمارات", flag: "🇦🇪", dialCode: "971", mobilePrefixes: ["50", "52", "54", "55", "56", "58"] },
  { code: "EG", name: "مصر", flag: "🇪🇬", dialCode: "20", mobilePrefixes: ["10", "11", "12", "15"] },
  { code: "JO", name: "الأردن", flag: "🇯🇴", dialCode: "962", mobilePrefixes: ["77", "78", "79"] },
  { code: "KW", name: "الكويت", flag: "🇰🇼", dialCode: "965", mobilePrefixes: ["5", "6", "9"] },
  { code: "QA", name: "قطر", flag: "🇶🇦", dialCode: "974", mobilePrefixes: ["3", "5", "6", "7"] },
  { code: "BH", name: "البحرين", flag: "🇧🇭", dialCode: "973", mobilePrefixes: ["3", "6"] },
  { code: "OM", name: "عُمان", flag: "🇴🇲", dialCode: "968", mobilePrefixes: ["7", "9"] },
  { code: "IQ", name: "العراق", flag: "🇮🇶", dialCode: "964", mobilePrefixes: ["75", "77", "78", "79"] },
  { code: "SY", name: "سوريا", flag: "🇸🇾", dialCode: "963", mobilePrefixes: ["9"] },
  { code: "LB", name: "لبنان", flag: "🇱🇧", dialCode: "961", mobilePrefixes: ["3", "70", "71", "76", "78", "79", "81"] },
  { code: "PS", name: "فلسطين", flag: "🇵🇸", dialCode: "970", mobilePrefixes: ["56", "59"] },
  { code: "LY", name: "ليبيا", flag: "🇱🇾", dialCode: "218", mobilePrefixes: ["91", "92", "93", "94"] },
  { code: "SD", name: "السودان", flag: "🇸🇩", dialCode: "249", mobilePrefixes: ["9", "1"] },
  { code: "MA", name: "المغرب", flag: "🇲🇦", dialCode: "212", mobilePrefixes: ["6", "7"] },
  { code: "DZ", name: "الجزائر", flag: "🇩🇿", dialCode: "213", mobilePrefixes: ["5", "6", "7"] },
  { code: "TN", name: "تونس", flag: "🇹🇳", dialCode: "216", mobilePrefixes: ["2", "4", "5", "9"] },
  { code: "TR", name: "تركيا", flag: "🇹🇷", dialCode: "90", mobilePrefixes: ["5"] },
];

// Normalize phone number: remove all non-digits, strip leading + or 00
function normalizeDigits(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  return d;
}

// Check if a phone number belongs to a given country based on dialCode + mobile prefixes
function phoneMatchesCountry(rawPhone: string, country: Country): boolean {
  if (country.code === "ALL" || !country.dialCode) return true;
  const digits = normalizeDigits(rawPhone);
  if (!digits) return false;
  const dc = country.dialCode;

  // Case 1: number contains the country code at the start
  if (digits.startsWith(dc)) {
    const rest = digits.slice(dc.length);
    return country.mobilePrefixes.some((p) => rest.startsWith(p));
  }

  // Case 2: local format starting with 0
  if (digits.startsWith("0")) {
    const local = digits.slice(1);
    return country.mobilePrefixes.some((p) => local.startsWith(p));
  }

  // Case 3: bare local number (no country code, no leading 0)
  return country.mobilePrefixes.some((p) => digits.startsWith(p));
}

export default function Index() {
  const [permissionState, setPermissionState] = useState<
    "idle" | "requesting" | "granted" | "denied"
  >("idle");
  const [loading, setLoading] = useState(false);
  const [contacts, setContacts] = useState<PhoneContact[]>([]);
  const [sentIds, setSentIds] = useState<Set<string>>(new Set());
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [smsAvailable, setSmsAvailable] = useState<boolean | null>(null);
  const [country, setCountry] = useState<Country>(COUNTRIES[0]);
  const [countryModalOpen, setCountryModalOpen] = useState(false);
  const [countrySearch, setCountrySearch] = useState("");

  useEffect(() => {
    (async () => {
      const available = await SMS.isAvailableAsync();
      setSmsAvailable(available);
      const [sentRaw, countryRaw] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEY),
        AsyncStorage.getItem(COUNTRY_KEY),
      ]);
      if (sentRaw) {
        try {
          setSentIds(new Set(JSON.parse(sentRaw) as string[]));
        } catch {}
      }
      if (countryRaw) {
        const found = COUNTRIES.find((c) => c.code === countryRaw);
        if (found) setCountry(found);
      }
    })();
  }, []);

  const persistSent = useCallback(async (ids: Set<string>) => {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(Array.from(ids)));
  }, []);

  const requestPermissionAndLoad = useCallback(async () => {
    setPermissionState("requesting");
    setLoading(true);
    try {
      const { status } = await Contacts.requestPermissionsAsync();
      if (status !== "granted") {
        setPermissionState("denied");
        setLoading(false);
        return;
      }
      setPermissionState("granted");

      const { data } = await Contacts.getContactsAsync({
        fields: [Contacts.Fields.PhoneNumbers, Contacts.Fields.Name],
      });

      const seenPhones = new Set<string>();
      const list: PhoneContact[] = [];
      for (const c of data) {
        if (!c.phoneNumbers || c.phoneNumbers.length === 0) continue;
        const rawPhone = c.phoneNumbers[0]?.number;
        if (!rawPhone) continue;
        const normalized = rawPhone.replace(/[^+\d]/g, "");
        if (!normalized) continue;
        const key = normalizeDigits(normalized);
        if (!key || seenPhones.has(key)) continue;
        seenPhones.add(key);
        list.push({
          id: c.id || key,
          name: c.name || "بدون اسم",
          phone: normalized,
        });
      }
      setContacts(list);
    } catch (e: any) {
      Alert.alert("خطأ", e?.message || "تعذر تحميل جهات الاتصال");
      setPermissionState("denied");
    } finally {
      setLoading(false);
    }
  }, []);

  // Contacts filtered by currently selected country
  const filteredContacts = useMemo(
    () => contacts.filter((c) => phoneMatchesCountry(c.phone, country)),
    [contacts, country]
  );

  const remaining = useMemo(
    () => filteredContacts.filter((c) => !sentIds.has(c.id)),
    [filteredContacts, sentIds]
  );

  const currentBatch = useMemo(
    () => remaining.slice(0, BATCH_SIZE),
    [remaining]
  );

  const totalBatches = useMemo(
    () => Math.max(1, Math.ceil(filteredContacts.length / BATCH_SIZE)),
    [filteredContacts.length]
  );

  const sentInFiltered = useMemo(
    () => filteredContacts.filter((c) => sentIds.has(c.id)).length,
    [filteredContacts, sentIds]
  );

  const completedBatches = useMemo(
    () => Math.floor(sentInFiltered / BATCH_SIZE),
    [sentInFiltered]
  );

  const progressPct = useMemo(() => {
    if (filteredContacts.length === 0) return 0;
    return Math.min(100, (sentInFiltered / filteredContacts.length) * 100);
  }, [filteredContacts.length, sentInFiltered]);

  const allDone = filteredContacts.length > 0 && remaining.length === 0;

  const handleSelectCountry = useCallback(async (c: Country) => {
    setCountry(c);
    setCountryModalOpen(false);
    setCountrySearch("");
    await AsyncStorage.setItem(COUNTRY_KEY, c.code);
  }, []);

  const handleSendBatch = useCallback(async () => {
    if (!message.trim()) {
      Alert.alert("تنبيه", "الرجاء كتابة نص الرسالة أولاً");
      return;
    }
    if (currentBatch.length === 0) return;

    if (smsAvailable === false) {
      Alert.alert(
        "غير متاح",
        "خدمة الرسائل غير متوفرة على هذا الجهاز. استخدم هاتفاً حقيقياً لتجربة الإرسال."
      );
      return;
    }

    setSending(true);
    try {
      const recipients = currentBatch.map((c) => c.phone);
      const result = await SMS.sendSMSAsync(recipients, message);

      if (result.result === "sent" || result.result === "unknown") {
        const next = new Set(sentIds);
        currentBatch.forEach((c) => next.add(c.id));
        setSentIds(next);
        await persistSent(next);
        Alert.alert(
          "تم",
          `تم تعليم دفعة من ${currentBatch.length} جهة اتصال كمرسلة.`
        );
      } else if (result.result === "cancelled") {
        Alert.alert(
          "تم الإلغاء",
          "لم يتم تعليم الدفعة. يمكنك المحاولة مرة أخرى."
        );
      }
    } catch (e: any) {
      Alert.alert("خطأ في الإرسال", e?.message || "حدث خطأ غير متوقع");
    } finally {
      setSending(false);
    }
  }, [message, currentBatch, sentIds, persistSent, smsAvailable]);

  const handleReset = useCallback(() => {
    Alert.alert(
      "إعادة تعيين",
      "هل أنت متأكد من رغبتك في إعادة تعيين التقدم؟ سيتم محو جميع جهات الاتصال المُعلّمة كمُرسلة.",
      [
        { text: "إلغاء", style: "cancel" },
        {
          text: "إعادة تعيين",
          style: "destructive",
          onPress: async () => {
            setSentIds(new Set());
            await AsyncStorage.removeItem(STORAGE_KEY);
          },
        },
      ]
    );
  }, []);

  const filteredCountryList = useMemo(() => {
    const q = countrySearch.trim();
    if (!q) return COUNTRIES;
    return COUNTRIES.filter(
      (c) =>
        c.name.includes(q) ||
        c.dialCode.includes(q) ||
        c.code.toLowerCase().includes(q.toLowerCase())
    );
  }, [countrySearch]);

  // ---------- Render ----------
  if (permissionState === "idle" || permissionState === "requesting") {
    return (
      <SafeAreaView style={styles.safe} testID="permission-screen">
        <StatusBar barStyle="dark-content" />
        <View style={styles.permissionWrap}>
          <View style={styles.iconCircle}>
            <Ionicons name="chatbubbles" size={44} color="#2563EB" />
          </View>
          <Text style={styles.permTitle}>إرسال رسائل جماعية</Text>
          <Text style={styles.permSubtitle}>
            يحتاج التطبيق للوصول إلى جهات الاتصال لإرسال الرسائل النصية على دفعات
            (٨٠٠ جهة اتصال لكل دفعة) بدون تكرار.
          </Text>

          <View style={styles.bulletCard}>
            <Bullet text="قراءة جهات الاتصال من هاتفك" />
            <Bullet text="تصفية حسب الدولة (اختياري) للإرسال لدولة معينة" />
            <Bullet text="إرسال الرسائل عبر تطبيق الرسائل في جهازك" />
            <Bullet text="لا يتم حفظ أي نص أو وقت إرسال" />
          </View>

          <TouchableOpacity
            testID="grant-permission-btn"
            style={[styles.primaryBtn, loading && styles.btnDisabled]}
            onPress={requestPermissionAndLoad}
            disabled={loading}
            activeOpacity={0.85}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons name="shield-checkmark" size={20} color="#fff" />
                <Text style={styles.primaryBtnText}>السماح والمتابعة</Text>
              </>
            )}
          </TouchableOpacity>

          <View style={styles.permCredit}>
            <Text style={styles.creditLabel}>تصميم وبرمجة</Text>
            <Text style={styles.creditName}>{DEVELOPER_NAME}</Text>
            <TouchableOpacity
              testID="whatsapp-perm-btn"
              style={styles.whatsappBtn}
              onPress={openDeveloperWhatsApp}
              activeOpacity={0.85}
            >
              <FontAwesome name="whatsapp" size={20} color="#fff" />
              <Text style={styles.whatsappBtnText}>تواصل عبر واتساب</Text>
            </TouchableOpacity>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (permissionState === "denied") {
    return (
      <SafeAreaView style={styles.safe} testID="permission-denied-screen">
        <View style={styles.permissionWrap}>
          <View style={[styles.iconCircle, { backgroundColor: "#FEE2E2" }]}>
            <Ionicons name="alert-circle" size={44} color="#DC2626" />
          </View>
          <Text style={styles.permTitle}>تم رفض الإذن</Text>
          <Text style={styles.permSubtitle}>
            لا يمكن متابعة العمل بدون صلاحية جهات الاتصال. يرجى منح الإذن من إعدادات الجهاز ثم المحاولة مجدداً.
          </Text>
          <TouchableOpacity
            testID="retry-permission-btn"
            style={styles.primaryBtn}
            onPress={requestPermissionAndLoad}
            activeOpacity={0.85}
          >
            <Text style={styles.primaryBtnText}>إعادة المحاولة</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} testID="main-dashboard">
      <StatusBar barStyle="dark-content" />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        <ScrollView
          contentContainerStyle={styles.scroll}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Header */}
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.overline}>أداة الإرسال الجماعي</Text>
              <Text style={styles.h1}>رسائل على دفعات</Text>
            </View>
            <TouchableOpacity
              testID="reset-btn"
              style={styles.headerIconBtn}
              onPress={handleReset}
              activeOpacity={0.7}
            >
              <Ionicons name="refresh" size={20} color="#6B7280" />
            </TouchableOpacity>
          </View>

          {/* Country Selector */}
          <TouchableOpacity
            testID="country-selector"
            style={styles.countryBtn}
            onPress={() => setCountryModalOpen(true)}
            activeOpacity={0.85}
          >
            <View style={styles.countryLeft}>
              <Text style={styles.flag}>{country.flag}</Text>
              <View>
                <Text style={styles.countryLabel}>الدولة المختارة</Text>
                <Text style={styles.countryName}>
                  {country.name}
                  {country.dialCode ? `  ·  +${country.dialCode}` : ""}
                </Text>
              </View>
            </View>
            <View style={styles.countryRight}>
              <Text style={styles.countryCount} testID="country-filtered-count">
                {filteredContacts.length}
              </Text>
              <Ionicons name="chevron-down" size={18} color="#6B7280" />
            </View>
          </TouchableOpacity>

          {country.code !== "ALL" && (
            <View style={styles.prefixHint}>
              <Ionicons name="funnel" size={14} color="#2563EB" />
              <Text style={styles.prefixHintText}>
                بادئات الجوال المقبولة: {country.mobilePrefixes.map((p) => `${p}×`).join("  /  ")}
              </Text>
            </View>
          )}

          {/* Stats Bento */}
          <View style={styles.statsGrid}>
            <StatCard
              testID="stat-total"
              label="إجمالي المطابقين"
              value={filteredContacts.length.toString()}
              icon="people"
              color="#2563EB"
            />
            <StatCard
              testID="stat-batch-size"
              label="حجم الدفعة"
              value={BATCH_SIZE.toString()}
              icon="albums"
              color="#0EA5E9"
            />
            <StatCard
              testID="stat-sent"
              label="تم الإرسال"
              value={sentInFiltered.toString()}
              icon="checkmark-done"
              color="#16A34A"
            />
            <StatCard
              testID="stat-remaining"
              label="المتبقي"
              value={remaining.length.toString()}
              icon="time"
              color="#F59E0B"
            />
          </View>

          {/* Progress Card */}
          <View style={styles.card} testID="progress-card">
            <View style={styles.rowBetween}>
              <Text style={styles.h3}>التقدم الإجمالي</Text>
              <Text style={styles.progressPctText} testID="progress-percent">
                {progressPct.toFixed(0)}%
              </Text>
            </View>

            <View style={styles.progressBarBg}>
              <View
                style={[styles.progressBarFill, { width: `${progressPct}%` }]}
                testID="progress-bar-fill"
              />
            </View>

            <View style={styles.rowBetween}>
              <Text style={styles.small}>
                الدفعة {Math.min(completedBatches + 1, totalBatches)} من {totalBatches}
              </Text>
              <Text style={styles.small} testID="batch-range">
                {filteredContacts.length === 0
                  ? "—"
                  : `${Math.min(sentInFiltered + 1, filteredContacts.length)} - ${Math.min(
                      sentInFiltered + currentBatch.length,
                      filteredContacts.length
                    )}`}
              </Text>
            </View>
          </View>

          {/* Message Composer */}
          <View style={styles.card}>
            <Text style={styles.h3}>نص الرسالة</Text>
            <Text style={styles.small}>اكتب الرسالة التي سيتم إرسالها لكل جهات اتصال الدفعة الحالية.</Text>
            <TextInput
              testID="message-input"
              style={styles.textarea}
              multiline
              numberOfLines={6}
              value={message}
              onChangeText={setMessage}
              placeholder="اكتب رسالتك هنا..."
              placeholderTextColor="#9CA3AF"
              textAlign="right"
              textAlignVertical="top"
            />
            <Text style={styles.charCount} testID="char-count">
              {message.length} حرف
            </Text>
          </View>

          {/* Primary CTA */}
          {allDone ? (
            <View style={styles.doneCard} testID="all-done-card">
              <Ionicons name="checkmark-circle" size={48} color="#16A34A" />
              <Text style={styles.doneTitle}>اكتمل الإرسال لجميع جهات الاتصال</Text>
              <Text style={styles.doneSubtitle}>
                تم تعليم جميع جهات الاتصال كمُرسلة ضمن هذه الدولة. استخدم "إعادة تعيين" للبدء من جديد.
              </Text>
              <TouchableOpacity
                testID="done-reset-btn"
                style={styles.secondaryBtn}
                onPress={handleReset}
              >
                <Ionicons name="refresh" size={18} color="#374151" />
                <Text style={styles.secondaryBtnText}>إعادة تعيين التقدم</Text>
              </TouchableOpacity>
            </View>
          ) : filteredContacts.length === 0 ? (
            <View style={styles.emptyCard} testID="empty-filtered-card">
              <Ionicons name="search" size={36} color="#9CA3AF" />
              <Text style={styles.emptyTitle}>لا توجد أرقام مطابقة</Text>
              <Text style={styles.emptySubtitle}>
                لم يتم العثور على جهات اتصال تطابق بادئات {country.name}. جرّب اختيار دولة أخرى أو "كل الدول".
              </Text>
            </View>
          ) : (
            <TouchableOpacity
              testID="send-batch-btn"
              style={[
                styles.primaryBtn,
                (sending || currentBatch.length === 0 || !message.trim()) &&
                  styles.btnDisabled,
              ]}
              onPress={handleSendBatch}
              disabled={sending || currentBatch.length === 0 || !message.trim()}
              activeOpacity={0.85}
            >
              {sending ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <>
                  <Ionicons name="send" size={20} color="#fff" />
                  <Text style={styles.primaryBtnText}>
                    {sentInFiltered === 0
                      ? `إرسال الدفعة الأولى (${currentBatch.length})`
                      : `إرسال الدفعة التالية (${currentBatch.length})`}
                  </Text>
                </>
              )}
            </TouchableOpacity>
          )}

          {/* Info footer */}
          <View style={styles.infoCard}>
            <Ionicons name="information-circle" size={18} color="#6B7280" />
            <Text style={styles.infoText}>
              سيتم فتح تطبيق الرسائل النصية في جهازك مع أرقام الدفعة معبأة مسبقاً. اضغط "إرسال" داخل تطبيق الرسائل لإتمام العملية.
            </Text>
          </View>

          {/* Developer Credit */}
          <View style={styles.credit} testID="developer-credit">
            <Text style={styles.creditLabel}>تصميم وبرمجة</Text>
            <Text style={styles.creditName}>{DEVELOPER_NAME}</Text>
            <TouchableOpacity
              testID="whatsapp-btn"
              style={styles.whatsappBtn}
              onPress={openDeveloperWhatsApp}
              activeOpacity={0.85}
            >
              <FontAwesome name="whatsapp" size={22} color="#fff" />
              <Text style={styles.whatsappBtnText}>تواصل عبر واتساب</Text>
            </TouchableOpacity>
            <Text style={styles.creditPhone} selectable>
              +{DEVELOPER_WHATSAPP.slice(0, 3)} {DEVELOPER_WHATSAPP.slice(3)}
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Country Picker Modal */}
      <Modal
        visible={countryModalOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setCountryModalOpen(false)}
      >
        <Pressable
          style={styles.modalBackdrop}
          onPress={() => setCountryModalOpen(false)}
        />
        <View style={styles.modalSheet} testID="country-modal">
          <View style={styles.modalHandle} />
          <Text style={styles.modalTitle}>اختر الدولة</Text>
          <View style={styles.searchWrap}>
            <Ionicons name="search" size={18} color="#9CA3AF" />
            <TextInput
              testID="country-search"
              style={styles.searchInput}
              value={countrySearch}
              onChangeText={setCountrySearch}
              placeholder="ابحث عن الدولة أو رمز المفتاح..."
              placeholderTextColor="#9CA3AF"
              textAlign="right"
            />
          </View>
          <FlatList
            data={filteredCountryList}
            keyExtractor={(item) => item.code}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => {
              const active = item.code === country.code;
              return (
                <TouchableOpacity
                  testID={`country-item-${item.code}`}
                  style={[styles.countryItem, active && styles.countryItemActive]}
                  onPress={() => handleSelectCountry(item)}
                  activeOpacity={0.8}
                >
                  <View style={styles.countryItemLeft}>
                    <Text style={styles.flag}>{item.flag}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.countryItemName}>{item.name}</Text>
                      {item.mobilePrefixes.length > 0 && (
                        <Text style={styles.countryItemSub}>
                          +{item.dialCode} · {item.mobilePrefixes.join(" / ")}
                        </Text>
                      )}
                    </View>
                  </View>
                  {active && (
                    <Ionicons name="checkmark-circle" size={22} color="#16A34A" />
                  )}
                </TouchableOpacity>
              );
            }}
            ItemSeparatorComponent={() => <View style={styles.separator} />}
            contentContainerStyle={{ paddingBottom: 30 }}
          />
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function Bullet({ text }: { text: string }) {
  return (
    <View style={styles.bulletRow}>
      <View style={styles.bulletDot} />
      <Text style={styles.bulletText}>{text}</Text>
    </View>
  );
}

function StatCard({
  testID,
  label,
  value,
  icon,
  color,
}: {
  testID: string;
  label: string;
  value: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
}) {
  return (
    <View style={styles.statItem} testID={testID}>
      <View style={[styles.statIcon, { backgroundColor: color + "15" }]}>
        <Ionicons name={icon} size={18} color={color} />
      </View>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F9FAFB" },
  scroll: { padding: 20, gap: 16, paddingBottom: 40 },

  // Permission screen
  permissionWrap: {
    flex: 1,
    justifyContent: "center",
    padding: 24,
    gap: 16,
  },
  iconCircle: {
    width: 84,
    height: 84,
    borderRadius: 42,
    backgroundColor: "#DBEAFE",
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginBottom: 8,
  },
  permTitle: {
    fontSize: 26,
    fontWeight: "800",
    color: "#111827",
    textAlign: "center",
  },
  permSubtitle: {
    fontSize: 15,
    color: "#6B7280",
    textAlign: "center",
    lineHeight: 24,
    marginBottom: 8,
  },
  bulletCard: {
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  bulletRow: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 10,
  },
  bulletDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: "#2563EB",
  },
  bulletText: {
    fontSize: 15,
    color: "#374151",
    flex: 1,
    textAlign: "right",
  },

  // Header
  header: {
    flexDirection: "row-reverse",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  overline: {
    fontSize: 11,
    fontWeight: "700",
    color: "#6B7280",
    letterSpacing: 1,
    textAlign: "right",
  },
  h1: {
    fontSize: 26,
    fontWeight: "800",
    color: "#111827",
    textAlign: "right",
    marginTop: 2,
  },
  h3: {
    fontSize: 16,
    fontWeight: "700",
    color: "#111827",
    textAlign: "right",
  },
  small: {
    fontSize: 13,
    color: "#6B7280",
    textAlign: "right",
  },
  headerIconBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },

  // Country selector
  countryBtn: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#fff",
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: "#E5E7EB",
  },
  countryLeft: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 12,
    flex: 1,
  },
  countryRight: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 6,
  },
  flag: {
    fontSize: 28,
  },
  countryLabel: {
    fontSize: 11,
    color: "#6B7280",
    fontWeight: "700",
    textAlign: "right",
  },
  countryName: {
    fontSize: 15,
    color: "#111827",
    fontWeight: "700",
    textAlign: "right",
    marginTop: 2,
  },
  countryCount: {
    fontSize: 14,
    fontWeight: "800",
    color: "#2563EB",
    backgroundColor: "#DBEAFE",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    overflow: "hidden",
  },

  prefixHint: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#EFF6FF",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  prefixHintText: {
    flex: 1,
    fontSize: 12,
    color: "#1E40AF",
    textAlign: "right",
    fontWeight: "600",
  },

  // Stats
  statsGrid: {
    flexDirection: "row-reverse",
    flexWrap: "wrap",
    gap: 12,
  },
  statItem: {
    flexBasis: "48%",
    flexGrow: 1,
    backgroundColor: "#fff",
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: "#F3F4F6",
    gap: 6,
    alignItems: "flex-end",
  },
  statIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 4,
  },
  statValue: {
    fontSize: 22,
    fontWeight: "800",
    color: "#111827",
    textAlign: "right",
  },
  statLabel: {
    fontSize: 12,
    color: "#6B7280",
    textAlign: "right",
  },

  // Card
  card: {
    backgroundColor: "#fff",
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    gap: 10,
  },
  rowBetween: {
    flexDirection: "row-reverse",
    justifyContent: "space-between",
    alignItems: "center",
  },
  progressPctText: {
    fontSize: 18,
    fontWeight: "800",
    color: "#16A34A",
  },
  progressBarBg: {
    height: 12,
    borderRadius: 6,
    backgroundColor: "#F3F4F6",
    overflow: "hidden",
  },
  progressBarFill: {
    height: "100%",
    backgroundColor: "#16A34A",
    borderRadius: 6,
  },

  // Textarea
  textarea: {
    minHeight: 120,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 12,
    padding: 12,
    fontSize: 15,
    color: "#111827",
    backgroundColor: "#F9FAFB",
    lineHeight: 22,
  },
  charCount: {
    fontSize: 12,
    color: "#9CA3AF",
    textAlign: "left",
  },

  // Buttons
  primaryBtn: {
    backgroundColor: "#2563EB",
    height: 56,
    borderRadius: 14,
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  primaryBtnText: {
    color: "#fff",
    fontSize: 16,
    fontWeight: "800",
  },
  btnDisabled: {
    opacity: 0.55,
  },
  secondaryBtn: {
    height: 48,
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    alignSelf: "center",
  },
  secondaryBtnText: {
    color: "#374151",
    fontSize: 14,
    fontWeight: "700",
  },

  // Done card
  doneCard: {
    backgroundColor: "#F0FDF4",
    borderWidth: 1,
    borderColor: "#BBF7D0",
    borderRadius: 18,
    padding: 20,
    alignItems: "center",
    gap: 10,
  },
  doneTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#15803D",
    textAlign: "center",
  },
  doneSubtitle: {
    fontSize: 14,
    color: "#166534",
    textAlign: "center",
    lineHeight: 22,
    marginBottom: 8,
  },

  // Empty filtered
  emptyCard: {
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    borderRadius: 18,
    padding: 24,
    alignItems: "center",
    gap: 8,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: "800",
    color: "#111827",
  },
  emptySubtitle: {
    fontSize: 13,
    color: "#6B7280",
    textAlign: "center",
    lineHeight: 20,
  },

  // Info
  infoCard: {
    flexDirection: "row-reverse",
    alignItems: "flex-start",
    gap: 10,
    backgroundColor: "#F3F4F6",
    borderRadius: 12,
    padding: 12,
  },
  infoText: {
    flex: 1,
    fontSize: 12,
    color: "#4B5563",
    lineHeight: 20,
    textAlign: "right",
  },

  // Developer credit
  credit: {
    marginTop: 10,
    paddingVertical: 20,
    paddingHorizontal: 16,
    backgroundColor: "#fff",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    alignItems: "center",
    gap: 8,
  },
  creditLabel: {
    fontSize: 12,
    color: "#6B7280",
    fontWeight: "600",
  },
  creditName: {
    fontSize: 17,
    fontWeight: "800",
    color: "#111827",
    textAlign: "center",
  },
  creditPhone: {
    fontSize: 12,
    color: "#6B7280",
    marginTop: 4,
    fontVariant: ["tabular-nums"],
  },
  whatsappBtn: {
    marginTop: 8,
    backgroundColor: "#25D366",
    paddingVertical: 12,
    paddingHorizontal: 22,
    borderRadius: 999,
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 10,
  },
  whatsappBtnText: {
    color: "#fff",
    fontWeight: "800",
    fontSize: 15,
  },
  permCredit: {
    marginTop: 24,
    alignItems: "center",
    gap: 6,
  },

  // Country Modal
  modalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(17, 24, 39, 0.5)",
  },
  modalSheet: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: "#fff",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: 16,
    paddingTop: 10,
    maxHeight: "85%",
  },
  modalHandle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: "#E5E7EB",
    alignSelf: "center",
    marginBottom: 10,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#111827",
    textAlign: "right",
    marginBottom: 10,
  },
  searchWrap: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#F3F4F6",
    borderRadius: 12,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  searchInput: {
    flex: 1,
    height: 44,
    fontSize: 14,
    color: "#111827",
  },
  countryItem: {
    flexDirection: "row-reverse",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderRadius: 12,
  },
  countryItemActive: {
    backgroundColor: "#EFF6FF",
  },
  countryItemLeft: {
    flexDirection: "row-reverse",
    alignItems: "center",
    gap: 12,
    flex: 1,
  },
  countryItemName: {
    fontSize: 15,
    fontWeight: "700",
    color: "#111827",
    textAlign: "right",
  },
  countryItemSub: {
    fontSize: 12,
    color: "#6B7280",
    marginTop: 2,
    textAlign: "right",
  },
  separator: {
    height: 1,
    backgroundColor: "#F3F4F6",
  },
});
