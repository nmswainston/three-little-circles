import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View, Text, Image, StyleSheet, FlatList, ListRenderItem, Platform, Alert, Pressable, AccessibilityInfo } from "react-native";
import MapView, { Marker, Region, PROVIDER_GOOGLE } from "react-native-maps";
import { useNavigation, useRoute, RouteProp } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Ionicons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { RootStackParamList } from "../navigation/types";
import { getAllEntries, getEntryById, getParksSummary } from "../data/query";
import { getDestination } from "../data/destinations";
import { challengeEntries, getChallenge, sharedParkId } from "../data/challenges";
import { labelOrFallback } from "../data/labels";
import { Coordinates, HiddenMickeyEntry } from "../data/types";
import { formatCoordinates } from "../lib/maps";
import { useOffline } from "../lib/useOffline";
import {
  distanceLabel,
  groupBySpot,
  nearest,
  sortByDistance,
  Spot,
  spotKey,
  unitsForRegion,
  WALKING_RANGE_METERS,
} from "../lib/geo";
import { describeSpot, pinnedLine } from "../lib/spots";
import { useFoundStore } from "../store/useFoundStore";
import { useSettingsStore } from "../store/useSettingsStore";
import { Theme, useStyles, useTheme } from "../theme/ThemeProvider";
import { spacing, radii, text, shadows } from "../theme/tokens";
import PageHeader from "../components/layout/PageHeader";
import ParkPicker from "../components/ParkPicker";
import EntryCard from "../components/EntryCard";
import ChallengeMapBanner from "../components/ChallengeMapBanner";
import { useUnlockStore } from "../store/useUnlockStore";
import { isParkLocked } from "../lib/unlock";

type NavigationProp = NativeStackNavigationProp<RootStackParamList>;

// Fallback when nothing in the current selection has coordinates.
const FALLBACK_REGION: Region = {
  latitude: 28.3852,
  longitude: -81.5639,
  latitudeDelta: 0.12,
  longitudeDelta: 0.12,
};

type MapRouteProp = RouteProp<RootStackParamList, "Map">;

// Images, not the built-in colored pins: the check mark tells found from not
// found without relying on red against green.
const PIN_FOUND = require("../../assets/pins/pin-found.png");
const PIN_UNFOUND = require("../../assets/pins/pin-unfound.png");
// The point of the pin sits on the spot. Android reads anchor, iOS centerOffset.
const PIN_ANCHOR = { x: 0.5, y: 1 };
const PIN_OFFSET = { x: 0, y: -22 };

type NearbyRow = { entry: HiddenMickeyEntry; trailingLabel: string };
const nearbyKey = (row: NearbyRow) => row.entry.id;
const entryKey = (entry: HiddenMickeyEntry) => entry.id;

export default function MapScreen() {
  const navigation = useNavigation<NavigationProp>();
  const route = useRoute<MapRouteProp>();
  const t = useTheme();
  const styles = useStyles(createStyles);
  const mapRef = useRef<MapView>(null);
  const markerRefs = useRef<Record<string, React.ElementRef<typeof Marker> | null>>({});
  const parks = useMemo(() => getParksSummary(), []);
  const [selectedParkId, setSelectedParkId] = useState<string | undefined>(parks[0]?.parkId);
  const [focusId, setFocusId] = useState<string | undefined>();
  // The pin whose finds are listed under the map. Only a pin that holds
  // several finds gets a list; a pin with one find opens it directly.
  const [selectedSpotKey, setSelectedSpotKey] = useState<string | undefined>();
  const found = useFoundStore((s) => s.found);
  const mapType = useSettingsStore((s) => s.mapType);
  const setMapType = useSettingsStore((s) => s.setMapType);
  const [locationGranted, setLocationGranted] = useState(false);
  const [locating, setLocating] = useState(false);
  const [position, setPosition] = useState<Coordinates | undefined>();
  const offline = useOffline();

  const handleSelectPark = (parkId: string | undefined) => {
    setFocusId(undefined);
    setSelectedSpotKey(undefined);
    navigation.setParams({ focusEntryId: undefined, challengeId: undefined });
    setSelectedParkId(parkId);
  };

  // Ask for location only when the user taps the locate button, then keep
  // the dot on for the rest of the session. A fix also sorts the list under
  // the map by distance, and if you're standing in a different park than
  // the picker shows, switches to it. "All" is left alone. When the park
  // switches, the fit-to-pins effect below takes over the zoom, so you see
  // the whole park with your dot in it.
  const goToMyLocation = async () => {
    if (locating) return;
    setLocating(true);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        Alert.alert("Location is off", "Allow location access for this app in your phone's settings to see where you are on the map.");
        return;
      }
      setLocationGranted(true);
      const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const here = { latitude: current.coords.latitude, longitude: current.coords.longitude };
      setPosition(here);
      setFocusId(undefined);
      // Asking where you are is asking for the closest-first list.
      setSelectedSpotKey(undefined);
      // The request that selected the pin is spent too. Left in place, "See
      // on map" for the same find would change nothing and bring nothing back.
      if (route.params?.focusEntryId) navigation.setParams({ focusEntryId: undefined });
      const closest = nearest(getAllEntries(), here);
      if (selectedParkId && closest && closest.meters <= WALKING_RANGE_METERS && closest.item.parkId !== selectedParkId) {
        handleSelectPark(closest.item.parkId);
      }
      mapRef.current?.animateToRegion({ ...here, latitudeDelta: 0.004, longitudeDelta: 0.004 }, 400);
    } catch {
      Alert.alert("Couldn't get your location", "Try again in a moment, or step somewhere with a clearer view of the sky.");
    } finally {
      setLocating(false);
    }
  };

  // "Show nearby finds" from the Parks home: find the guest right away, then
  // clear the flag so coming back to the tab does not ask again.
  const locateOnOpen = route.params?.locate;
  useEffect(() => {
    if (!locateOnOpen) return;
    navigation.setParams({ locate: undefined });
    goToMyLocation().catch(() => {});
    // goToMyLocation is rebuilt every render; only the flag should trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locateOnOpen]);

  // "See on map" from an entry: select its park and remember it for the zoom
  // below. Its pin is selected too, so when the find shares the pin with
  // others, they are listed under the map.
  const focusEntryId = route.params?.focusEntryId;
  useEffect(() => {
    if (!focusEntryId) return;
    const entry = getEntryById(focusEntryId);
    if (!entry?.coordinates) return;
    setSelectedParkId(entry.parkId);
    setFocusId(entry.id);
    setSelectedSpotKey(spotKey(entry.coordinates));
  }, [focusEntryId]);

  // "Show these on the map" from a challenge: only its finds, in its park when
  // they share one, until the guest picks a park or clears the filter.
  const challengeId = route.params?.challengeId;
  const challenge = challengeId ? getChallenge(challengeId) : undefined;
  const challengeIds = useMemo(
    () => (challenge ? new Set(challengeEntries(challenge).map((e) => e.id)) : undefined),
    [challenge]
  );
  useEffect(() => {
    if (!challenge) return;
    setFocusId(undefined);
    setSelectedSpotKey(undefined);
    setSelectedParkId(sharedParkId(challengeEntries(challenge)));
  }, [challenge]);

  // Long-press copies the spot's coordinates, ready to paste into an entry file.
  // The clipboard module is loaded on demand so a build made before it was
  // added still runs; it just shows the numbers instead of copying them.
  const handleLongPress = async (coordinate: { latitude: number; longitude: number }) => {
    const text = formatCoordinates(coordinate);
    try {
      const Clipboard: typeof import("expo-clipboard") = require("expo-clipboard");
      await Clipboard.setStringAsync(text);
      Alert.alert("Coordinates copied", `${text}\n\nPaste into the entry's coordinates field.`);
    } catch {
      Alert.alert("Coordinates", `${text}\n\nCopying needs a newer build of the app; write these down for now.`);
    }
  };

  const visible = useMemo(
    () =>
      getAllEntries().filter(
        (e) => (!selectedParkId || e.parkId === selectedParkId) && (!challengeIds || challengeIds.has(e.id))
      ),
    [selectedParkId, challengeIds]
  );
  // A locked park's finds get no pin and no distance, since either one gives
  // the spot away. They stay in the list under the map as locked cards.
  const unlocked = useUnlockStore((s) => s.unlocked);
  const lockedEntries = useMemo(() => visible.filter((e) => isParkLocked(e.parkId, unlocked)), [visible, unlocked]);
  const open = useMemo(
    () => (lockedEntries.length === 0 ? visible : visible.filter((e) => !isParkLocked(e.parkId, unlocked))),
    [visible, lockedEntries, unlocked]
  );
  const pinned = useMemo(() => open.filter((e) => e.coordinates), [open]);
  // Coordinates are per building, so many finds share a point. One pin per
  // spot: stacked pins would let a tap reach only whichever find is on top.
  const spots = useMemo(() => groupBySpot(pinned), [pinned]);
  // Looked up in the current pins, so a pin that leaves the map (another
  // park, a challenge, a lock) takes its list with it.
  const selectedSpot = useMemo(() => {
    const spot = selectedSpotKey ? spots.find((s) => s.key === selectedSpotKey) : undefined;
    return spot && spot.items.length > 1 ? spot : undefined;
  }, [spots, selectedSpotKey]);
  const selectedCopy = selectedSpot
    ? describeSpot(selectedSpot.items, selectedSpot.items.filter((e) => e.id in found).length)
    : undefined;
  const unpinnedOnly = useMemo(() => open.filter((e) => !e.coordinates), [open]);
  const unpinned = useMemo(() => [...unpinnedOnly, ...lockedEntries], [unpinnedOnly, lockedEntries]);
  // Once we know where you are, the list under the map is closest first.
  const nearby = useMemo(() => (position ? sortByDistance(pinned, position) : undefined), [pinned, position]);
  const withinWalk = nearby ? nearby.filter((n) => n.meters <= WALKING_RANGE_METERS).length : 0;
  // One flat list for the closest-first cards, with the unpinned entries at
  // the end. The lists under the map are virtualized: with every park
  // selected they would otherwise mount a card for every entry at once.
  const nearbyRows = useMemo<NearbyRow[] | undefined>(() => {
    if (!nearby) return undefined;
    return [
      ...nearby.map(({ item, meters }) => ({
        entry: item,
        trailingLabel: distanceLabel(meters, unitsForRegion(getDestination(item.parkId)?.region)),
      })),
      ...unpinnedOnly.map((entry) => ({ entry, trailingLabel: "No pin yet" })),
      ...lockedEntries.map((entry) => ({ entry, trailingLabel: "Locked" })),
    ];
  }, [nearby, unpinnedOnly, lockedEntries]);
  const renderNearby = useCallback<ListRenderItem<NearbyRow>>(
    ({ item }) => <EntryCard entry={item.entry} showLocation trailingLabel={item.trailingLabel} />,
    []
  );
  const renderUnpinned = useCallback<ListRenderItem<HiddenMickeyEntry>>(
    ({ item }) => <EntryCard entry={item} showLocation />,
    []
  );
  // When the header already names the attraction, the cards skip the place line.
  const renderSpotEntry = useCallback<ListRenderItem<HiddenMickeyEntry>>(({ item }) => <EntryCard entry={item} />, []);

  // A "See on map" request is spent once the guest opens or closes a pin's
  // list themselves. The navigator keeps the param until it is cleared, and a
  // param that has not changed does nothing, so without this, asking for the
  // same find again would leave whatever list was showing.
  const dropFocusRequest = () => {
    if (focusEntryId) navigation.setParams({ focusEntryId: undefined });
  };

  // A shared pin's label cannot open one find, so it lists them under the map.
  const openSpot = (spot: Spot<HiddenMickeyEntry>) => {
    setSelectedSpotKey(spot.key);
    dropFocusRequest();
    const copy = describeSpot(spot.items, spot.items.filter((e) => e.id in found).length);
    // The list appears away from the pin that was pressed. The count in its
    // header is a live region, which Android reads on its own. iOS has no
    // live regions, so it gets an announcement instead.
    if (Platform.OS === "ios") {
      AccessibilityInfo.announceForAccessibility(`${copy.title}, ${copy.detail}. Listed under the map.`);
    }
  };
  const closeSpot = () => {
    setSelectedSpotKey(undefined);
    dropFocusRequest();
  };
  const [mapReady, setMapReady] = useState(false);

  const fitToPins = useCallback(() => {
    if (!mapReady) return;
    if (focusId) {
      const spot = spots.find((s) => s.items.some((e) => e.id === focusId));
      if (spot) {
        mapRef.current?.animateToRegion(
          { ...spot.coordinates, latitudeDelta: 0.004, longitudeDelta: 0.004 },
          400
        );
        setTimeout(() => markerRefs.current[spot.key]?.showCallout(), 600);
        return;
      }
    }
    if (spots.length === 0) {
      mapRef.current?.animateToRegion(FALLBACK_REGION, 300);
      return;
    }
    mapRef.current?.fitToCoordinates(
      spots.map((s) => s.coordinates),
      { edgePadding: { top: 80, right: 60, bottom: 80, left: 60 }, animated: true }
    );
  }, [mapReady, spots, focusId]);

  // Zooming before the native map has loaded is silently ignored, so wait for
  // onMapReady and re-run whenever the selection changes.
  useEffect(() => {
    fitToPins();
  }, [fitToPins]);

  return (
    <View style={styles.screen}>
      <PageHeader title="Map" subtitle="Sightlines and queues." />
      <ParkPicker parks={parks} selectedParkId={selectedParkId} onSelect={handleSelectPark} />
      {challenge && (
        <ChallengeMapBanner
          challenge={challenge}
          total={visible.length}
          pinned={pinned.length}
          found={visible.filter((e) => e.id in found).length}
          onClear={() => navigation.setParams({ challengeId: undefined })}
        />
      )}
      {offline && (
        <View style={styles.offlineNote} accessible accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Ionicons name="cloud-offline-outline" size={20} color={t.colors.textSecondary} />
          <Text style={styles.offlineText}>
            You're offline. Pins and the list still work, but the map background may not load. Your location does not need a signal.
          </Text>
        </View>
      )}
      <View style={styles.mapContainer}>
        <MapView
          ref={mapRef}
          style={styles.map}
          // Android only renders Google Maps; iOS keeps Apple Maps, which needs no key.
          provider={Platform.OS === "android" ? PROVIDER_GOOGLE : undefined}
          initialRegion={FALLBACK_REGION}
          mapType={mapType}
          showsUserLocation={locationGranted}
          showsMyLocationButton={false}
          onMapReady={() => setMapReady(true)}
          onLongPress={(event) => handleLongPress(event.nativeEvent.coordinate)}
        >
          {spots.map((spot) => {
            const ref = (marker: React.ElementRef<typeof Marker> | null) => {
              markerRefs.current[spot.key] = marker;
            };
            if (spot.items.length === 1) {
              const entry = spot.items[0];
              return (
                <Marker
                  key={spot.key}
                  ref={ref}
                  coordinate={spot.coordinates}
                  title={labelOrFallback(entry.display?.entryTitle, "Hidden Find")}
                  description={entry.display?.attractionName}
                  image={entry.id in found ? PIN_FOUND : PIN_UNFOUND}
                  anchor={PIN_ANCHOR}
                  centerOffset={PIN_OFFSET}
                  onCalloutPress={() => navigation.navigate("EntryDetail", { entryId: entry.id })}
                />
              );
            }
            // Several finds on one pin: the label names the place they share
            // and pressing it lists them, and the pin only turns the found
            // pin once nothing here is left to find.
            const foundHere = spot.items.filter((e) => e.id in found).length;
            const copy = describeSpot(spot.items, foundHere);
            return (
              <Marker
                key={spot.key}
                ref={ref}
                coordinate={spot.coordinates}
                title={copy.title}
                description={copy.detail}
                accessibilityLabel={`${copy.title}, ${copy.detail}`}
                image={foundHere === spot.items.length ? PIN_FOUND : PIN_UNFOUND}
                anchor={PIN_ANCHOR}
                centerOffset={PIN_OFFSET}
                onCalloutPress={() => openSpot(spot)}
              />
            );
          })}
        </MapView>

        {/* Top left: the controls hold the top right, and Google's logo the bottom left. */}
        <View
          style={styles.mapKey}
          pointerEvents="none"
          accessible
          accessibilityLabel="Map key: a pin with a check mark is found, a pin with a dot is not found"
        >
          <View style={styles.mapKeyItem}>
            <Image source={PIN_FOUND} style={styles.mapKeyPin} />
            <Text style={styles.mapKeyText}>Found</Text>
          </View>
          <View style={styles.mapKeyItem}>
            <Image source={PIN_UNFOUND} style={styles.mapKeyPin} />
            <Text style={styles.mapKeyText}>Not found</Text>
          </View>
        </View>

        <View style={styles.controls}>
          <Pressable
            onPress={() => setMapType(mapType === "standard" ? "hybrid" : "standard")}
            accessibilityRole="button"
            accessibilityState={{ selected: mapType === "hybrid" }}
            accessibilityLabel={mapType === "hybrid" ? "Switch to drawn map" : "Switch to satellite view"}
            style={({ pressed }) => [styles.control, mapType === "hybrid" && styles.controlActive, pressed && styles.controlPressed]}
          >
            <Ionicons name="layers-outline" size={22} color={mapType === "hybrid" ? t.colors.onPrimary : t.colors.text} />
          </Pressable>
          <Pressable
            onPress={goToMyLocation}
            disabled={locating}
            accessibilityRole="button"
            accessibilityLabel="Show my location"
            accessibilityState={{ busy: locating }}
            style={({ pressed }) => [styles.control, (pressed || locating) && styles.controlPressed]}
          >
            <Ionicons name={locationGranted ? "locate" : "locate-outline"} size={22} color={t.colors.text} />
          </Pressable>
        </View>
      </View>
      {selectedSpot && selectedCopy ? (
        <>
          <View style={styles.spotHeader}>
            <View style={styles.spotHeading}>
              <Text style={styles.listTitle} accessibilityRole="header" numberOfLines={2}>
                {selectedCopy.title}
              </Text>
              <Text style={styles.listMeta} accessibilityLiveRegion="polite">
                {selectedCopy.detail}
              </Text>
            </View>
            <Pressable
              onPress={closeSpot}
              accessibilityRole="button"
              accessibilityLabel="Close this pin's finds"
              style={({ pressed }) => [styles.spotClose, pressed && styles.controlPressed]}
            >
              <Text style={styles.spotCloseText}>Close</Text>
            </Pressable>
          </View>
          <FlatList
            // A fresh list per pin, so the next one starts at its top.
            key={selectedSpot.key}
            data={selectedSpot.items}
            keyExtractor={entryKey}
            renderItem={selectedCopy.oneAttraction ? renderSpotEntry : renderUnpinned}
            style={styles.nearbyList}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            initialNumToRender={6}
            windowSize={5}
          />
        </>
      ) : nearbyRows ? (
        <>
          <View style={styles.listHeader}>
            <Text style={styles.listTitle} accessibilityRole="header">
              Closest to you
            </Text>
            <Text style={styles.listMeta}>
              {withinWalk === 0 ? "None within a walk" : `${withinWalk} within a walk`}
            </Text>
          </View>
          <FlatList
            data={nearbyRows}
            keyExtractor={nearbyKey}
            renderItem={renderNearby}
            style={styles.nearbyList}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            initialNumToRender={6}
            windowSize={5}
          />
        </>
      ) : (
        <>
          <Text style={styles.summary}>
            {pinnedLine(pinned.length, spots.length)}{unpinnedOnly.length > 0 ? `, ${unpinnedOnly.length} without a location yet` : ""}{lockedEntries.length > 0 ? `, ${lockedEntries.length} in locked parks` : ""}. Tap a pin, then its label, for details. Tap the locate button to sort by distance. Long-press the map to copy a spot's coordinates.
          </Text>
          {unpinned.length > 0 && (
            <FlatList
              data={unpinned}
              keyExtractor={entryKey}
              renderItem={renderUnpinned}
              style={styles.unpinnedList}
              contentContainerStyle={styles.listContent}
              showsVerticalScrollIndicator={false}
              initialNumToRender={6}
              windowSize={5}
            />
          )}
        </>
      )}
    </View>
  );
}

const createStyles = (t: Theme) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: t.colors.background,
    },
    mapContainer: {
      flex: 1,
      marginHorizontal: spacing.lg,
      borderRadius: radii.lg,
      overflow: "hidden",
      backgroundColor: t.colors.surface,
    },
    map: {
      flex: 1,
    },
    offlineNote: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      marginHorizontal: spacing.lg,
      marginBottom: spacing.sm,
      paddingHorizontal: spacing.md - 2,
      paddingVertical: spacing.sm,
      backgroundColor: t.colors.surface,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: t.colors.controlBorder,
    },
    offlineText: {
      flex: 1,
      ...text.bodySmall,
      color: t.colors.textSecondary,
    },
    mapKey: {
      position: "absolute",
      top: spacing.md - 4,
      left: spacing.md - 4,
      flexDirection: "row",
      gap: spacing.md - 4,
      paddingHorizontal: spacing.sm + 2,
      paddingVertical: spacing.sm - 2,
      backgroundColor: t.colors.surface,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: t.colors.border,
      ...shadows.md,
    },
    mapKeyItem: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.xs,
    },
    mapKeyPin: {
      width: 17,
      height: 22,
    },
    mapKeyText: {
      ...text.bodySmall,
      color: t.colors.text,
    },
    controls: {
      position: "absolute",
      top: spacing.md - 4,
      right: spacing.md - 4,
      gap: spacing.sm + 2,
    },
    control: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: t.colors.surface,
      borderWidth: 1,
      borderColor: t.colors.border,
      alignItems: "center",
      justifyContent: "center",
      ...shadows.md,
    },
    controlActive: {
      backgroundColor: t.colors.primary,
      borderColor: t.colors.primary,
    },
    controlPressed: {
      opacity: 0.8,
    },
    summary: {
      ...text.bodySmall,
      color: t.colors.textMuted,
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm,
    },
    unpinnedList: {
      maxHeight: 220,
    },
    nearbyList: {
      maxHeight: 300,
    },
    listHeader: {
      flexDirection: "row",
      alignItems: "baseline",
      justifyContent: "space-between",
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md - 4,
      paddingBottom: spacing.xs,
    },
    listTitle: {
      ...text.sectionTitle,
      color: t.colors.text,
    },
    spotHeader: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md - 4,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.sm,
      paddingBottom: spacing.xs,
    },
    spotHeading: {
      flex: 1,
      gap: 2,
    },
    spotClose: {
      minHeight: 44,
      paddingHorizontal: spacing.md,
      borderRadius: radii.full,
      borderWidth: 1,
      borderColor: t.colors.controlBorder,
      alignItems: "center",
      justifyContent: "center",
    },
    spotCloseText: {
      ...text.chip,
      color: t.colors.text,
    },
    listMeta: {
      ...text.meta,
      color: t.colors.textSecondary,
    },
    listContent: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.md,
      gap: spacing.sm + 2,
    },
  });
