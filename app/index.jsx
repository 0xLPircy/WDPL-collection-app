// App.js
import AsyncStorage from "@react-native-async-storage/async-storage";
import DateTimePicker from "@react-native-community/datetimepicker";
import NetInfo from "@react-native-community/netinfo";
import { useEffect, useState } from "react";
import {
  Alert,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

const COLLECTORS = ["Raju", "Ranganna", "Arjun", "Rocky", "Jagga", "Farm"];
const ALCOHOL_OPS = ["+ve", "-ve", "NA"];
const STORAGE_KEYS = {
  COLLECTIONS: "@collections",
  DEDUCTIONS: "@deductions",
  BATCHES: "@batches",
  PENDING_SYNC: "@pending_sync",
  LAST_SYNC: "@last_sync",
};

// Google Sheets API endpoint
const SHEETS_API_URL =
  "https://script.google.com/macros/s/AKfycbzJdhpHD8FRDGH4xSmi737pB5E_yy257qLB8MwtUPutevk8yJcKgp30j0H0yZjfmQ_8ig/exec";

export default function App() {
  const [collections, setCollections] = useState([]);
  const [deductions, setDeductions] = useState([]);
  const [batches, setBatches] = useState({});
  const [pendingSync, setPendingSync] = useState([]);
  const [isOnline, setIsOnline] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [activeTab, setActiveTab] = useState("collections");
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDeductionModal, setShowDeductionModal] = useState(false);
  const [editingCollection, setEditingCollection] = useState(null);
  const [selectedBatch, setSelectedBatch] = useState(null);
  const [loader, setLoader] = useState(true);

  // Form state
  const [formData, setFormData] = useState({
    collectorName: COLLECTORS[0],
    arrivalTime: new Date(),
    quantity: "",
    CLR: "",
    FAT: "",
    SNF: "",
    water: "",
    alcohol: ALCOHOL_OPS[2],
    MBRT: "",
    Batch: "",
  });

  const [deductionForm, setDeductionForm] = useState({
    reason: "",
    quantity: "",
  });

  const [showArrivalPicker, setShowArrivalPicker] = useState(false);

  // Load data on mount
  useEffect(() => {
    initializeApp();
  }, []);

  // Initialize app - load local data first, then sync if online
  const initializeApp = async () => {
    setLoader(true);
    await loadLocalData();
    await setupNetworkListener();

    // Check if we need to fetch from sheets
    const needsSync = await checkIfNeedsSync();
    if (needsSync) {
      await fetchFromSheets();
    }

    setLoader(false);
  };

  // Check if app needs to sync (no pending changes)
  const checkIfNeedsSync = async () => {
    try {
      const pendingData = await AsyncStorage.getItem(STORAGE_KEYS.PENDING_SYNC);
      const pending = pendingData ? JSON.parse(pendingData) : [];

      // Only fetch if there are no pending changes
      return pending.length === 0 && isOnline;
    } catch (error) {
      console.error("Error checking sync status:", error);
      return false;
    }
  };

  // Fetch data from Google Sheets
  const fetchFromSheets = async () => {
    if (!isOnline) {
      console.log("Offline - skipping fetch");
      return;
    }

    try {
      // console.log("Fetching data from Google Sheets...");
      const response = await fetch(SHEETS_API_URL, {
        method: "GET",
        headers: { "Content-Type": "application/json" },
      });

      if (response.ok) {
        const data = await response.json();

        if (data.success) {
          // Process collections
          const fetchedCollections = data.collections.map((c) => ({
            BUID: c.BUID || c["BUID"],
            collectorName: c["Collector Name"] || c.collectorName,
            arrivalTime: c["Arrival Time"] || c.arrivalTime,
            quantity: parseFloat(c.Quantity || c.quantity || 0),
            CLR: parseFloat(c.CLR || -1),
            FAT: parseFloat(c.FAT || -1),
            SNF: parseFloat(c.SNF || -1),
            water: parseFloat(c.Water || c.water || -1),
            alcohol: c.Alcohol || c.alcohol || "NA",
            MBRT: parseFloat(c.MBRT || -1),
            Batch: c.Batch || "",
            timestamp: c.Timestamp || c.timestamp,
          }));

          // Process deductions
          const fetchedDeductions = data.deductions.map((d) => ({
            id: d.ID || d.id,
            batch: d.Batch || d.batch,
            reason: d.Reason || d.reason,
            quantity: parseFloat(d.Quantity || d.quantity || 0),
            timestamp: d.Timestamp || d.timestamp,
          }));

          // Process batches
          const fetchedBatches = {};
          data.batches.forEach((b) => {
            const batchName = b["Batch Name"] || b.batch;
            const dispatched =
              (b.Dispatched || b.dispatched) === "YES" ||
              (b.Dispatched || b.dispatched) === true;
            fetchedBatches[batchName] = { dispatched };
          });

          // Update state and storage
          setCollections(fetchedCollections);
          setDeductions(fetchedDeductions);
          setBatches(fetchedBatches);

          await saveLocalData(STORAGE_KEYS.COLLECTIONS, fetchedCollections);
          await saveLocalData(STORAGE_KEYS.DEDUCTIONS, fetchedDeductions);
          await saveLocalData(STORAGE_KEYS.BATCHES, fetchedBatches);
          await AsyncStorage.setItem(
            STORAGE_KEYS.LAST_SYNC,
            new Date().toISOString(),
          );

          // console.log("Data fetched successfully:", {
          //   collections: fetchedCollections.length,
          //   deductions: fetchedDeductions.length,
          //   batches: Object.keys(fetchedBatches).length,
          // });
        }
      }
    } catch (error) {
      console.error("Error fetching from sheets:", error);
      // Don't show error to user, just use local data
    }
  };

  // Network listener
  const setupNetworkListener = async () => {
    const unsubscribe = NetInfo.addEventListener(async (state) => {
      setIsOnline(state.isConnected);

      if (state.isConnected) {
        // First sync pending changes
        await syncPendingData();

        // Then fetch latest data if no pending changes
        const pending = await AsyncStorage.getItem(STORAGE_KEYS.PENDING_SYNC);
        const pendingArray = pending ? JSON.parse(pending) : [];
        if (pendingArray.length === 0) {
          await fetchFromSheets();
        }
      }
    });

    return unsubscribe;
  };

  // Load local data
  const loadLocalData = async () => {
    try {
      const collectionsData = await AsyncStorage.getItem(
        STORAGE_KEYS.COLLECTIONS,
      );
      const deductionsData = await AsyncStorage.getItem(
        STORAGE_KEYS.DEDUCTIONS,
      );
      const batchesData = await AsyncStorage.getItem(STORAGE_KEYS.BATCHES);
      const pendingData = await AsyncStorage.getItem(STORAGE_KEYS.PENDING_SYNC);

      if (collectionsData) setCollections(JSON.parse(collectionsData));
      if (deductionsData) setDeductions(JSON.parse(deductionsData));
      if (batchesData) setBatches(JSON.parse(batchesData));
      if (pendingData) setPendingSync(JSON.parse(pendingData));
    } catch (error) {
      console.error("Error loading data:", error);
    }
  };

  // Save data locally
  const saveLocalData = async (type, data) => {
    try {
      await AsyncStorage.setItem(type, JSON.stringify(data));
    } catch (error) {
      console.error("Error saving data:", error);
    }
  };

  // Generate BUID based on current time
  const generateBUID = () => {
    const now = new Date();
    return `BUID${now.getFullYear()}${String(now.getMonth() + 1).padStart(
      2,
      "0",
    )}${String(now.getDate()).padStart(2, "0")}${String(
      now.getHours(),
    ).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(
      now.getSeconds(),
    ).padStart(2, "0")}${String(now.getMilliseconds()).padStart(3, "0")}`;
  };

  // Format time for display
  const formatTime = (date) => {
    return new Date(date).toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  // Add new collection
  const handleAddCollection = async () => {
    if (!formData.quantity || !formData.Batch) {
      Alert.alert("Error", "Please fill quantity and batch fields");
      return;
    }

    const newCollection = {
      BUID: generateBUID(),
      collectorName: formData.collectorName,
      arrivalTime: formData.arrivalTime.toISOString(),
      quantity: parseFloat(formData.quantity),
      CLR: parseFloat(formData.CLR) || -1,
      FAT: parseFloat(formData.FAT) || -1,
      SNF: parseFloat(formData.SNF) || -1,
      water: parseFloat(formData.water) || -1,
      alcohol: formData.alcohol,
      MBRT: parseFloat(formData.MBRT) || -1,
      Batch: formData.Batch,
      timestamp: new Date().toISOString(),
    };

    const updatedCollections = [...collections, newCollection];
    await setCollections(updatedCollections);
    await saveLocalData(STORAGE_KEYS.COLLECTIONS, updatedCollections);

    // Create batch if it doesn't exist
    if (!batches[formData.Batch]) {
      const updatedBatches = {
        ...batches,
        [formData.Batch]: { dispatched: false },
      };
      setBatches(updatedBatches);
      await saveLocalData(STORAGE_KEYS.BATCHES, updatedBatches);
    }

    // Add to pending sync
    const updatedPending = [
      ...pendingSync,
      { type: "add", data: newCollection },
    ];
    setPendingSync(updatedPending);
    await saveLocalData(STORAGE_KEYS.PENDING_SYNC, updatedPending);

    resetForm();
    setShowAddModal(false);
    Alert.alert("Success", "Collection added successfully");
  };

  // Edit collection
  const handleEditCollection = async () => {
    if (!formData.quantity || !formData.Batch) {
      Alert.alert("Error", "Please fill quantity and batch fields");
      return;
    }

    const updatedCollection = {
      ...editingCollection,
      collectorName: formData.collectorName,
      arrivalTime: formData.arrivalTime.toISOString(),
      quantity: parseFloat(formData.quantity),
      CLR: parseFloat(formData.CLR) || -1,
      FAT: parseFloat(formData.FAT) || -1,
      SNF: parseFloat(formData.SNF) || -1,
      water: parseFloat(formData.water) || -1,
      alcohol: formData.alcohol,
      MBRT: parseFloat(formData.MBRT) || -1,
      Batch: formData.Batch,
    };

    const updatedCollections = collections.map((c) =>
      c.BUID === editingCollection.BUID ? updatedCollection : c,
    );
    setCollections(updatedCollections);
    await saveLocalData(STORAGE_KEYS.COLLECTIONS, updatedCollections);

    // Create new batch if changed and doesn't exist
    if (!batches[formData.Batch]) {
      const updatedBatches = {
        ...batches,
        [formData.Batch]: { dispatched: false },
      };
      setBatches(updatedBatches);
      await saveLocalData(STORAGE_KEYS.BATCHES, updatedBatches);
    }

    // Add to pending sync
    const updatedPending = [
      ...pendingSync,
      { type: "edit", data: updatedCollection },
    ];
    setPendingSync(updatedPending);
    await saveLocalData(STORAGE_KEYS.PENDING_SYNC, updatedPending);

    resetForm();
    setShowEditModal(false);
    setEditingCollection(null);
    Alert.alert("Success", "Collection updated successfully");
  };

  // Add deduction
  const handleAddDeduction = async () => {
    if (!deductionForm.reason || !deductionForm.quantity) {
      Alert.alert("Error", "Please fill all fields");
      return;
    }

    const newDeduction = {
      id: generateBUID(),
      batch: selectedBatch,
      reason: deductionForm.reason,
      quantity: parseFloat(deductionForm.quantity),
      timestamp: new Date().toISOString(),
    };

    const updatedDeductions = [...deductions, newDeduction];
    setDeductions(updatedDeductions);
    await saveLocalData(STORAGE_KEYS.DEDUCTIONS, updatedDeductions);

    // Add to pending sync
    const updatedPending = [
      ...pendingSync,
      { type: "deduction", data: newDeduction },
    ];
    setPendingSync(updatedPending);
    await saveLocalData(STORAGE_KEYS.PENDING_SYNC, updatedPending);

    setDeductionForm({ reason: "", quantity: "" });
    setShowDeductionModal(false);
    setSelectedBatch(null);
    Alert.alert("Success", "Deduction added successfully");
  };

  // Toggle batch dispatch status
  // Toggle batch dispatch status
  const toggleBatchDispatch = async (batchName) => {
    Alert.alert(
      "Confirm Dispatch",
      `Are you sure you want to mark Batch "${batchName}" as dispatched? This action cannot be undone.`,
      [
        {
          text: "Cancel",
          style: "cancel",
        },
        {
          text: "Confirm",
          style: "destructive",
          onPress: async () => {
            const updatedBatches = {
              ...batches,
              [batchName]: { dispatched: !batches[batchName].dispatched },
            };
            setBatches(updatedBatches);
            await saveLocalData(STORAGE_KEYS.BATCHES, updatedBatches);

            // Add to pending sync
            const updatedPending = [
              ...pendingSync,
              {
                type: "batch_dispatch",
                data: {
                  batch: batchName,
                  dispatched: updatedBatches[batchName].dispatched,
                },
              },
            ];
            setPendingSync(updatedPending);
            await saveLocalData(STORAGE_KEYS.PENDING_SYNC, updatedPending);
          },
        },
      ],
    );
  };

  // Sync pending data with Google Sheets
  const syncPendingData = async () => {
    // console.log("Syncing pending data...", pendingSync);
    setLoader(true);
    if (pendingSync.length === 0) {
      await fetchFromSheets();
      setLoader(false);
      return;
    }

    try {
      const response = await fetch(SHEETS_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actions: pendingSync }),
      });

      if (response.ok) {
        setPendingSync([]);
        await saveLocalData(STORAGE_KEYS.PENDING_SYNC, []);
        Alert.alert("Success", "Data synced with Google Sheets");

        // After successful sync, fetch latest data
        await fetchFromSheets();
      }
    } catch (error) {
      console.error("Sync error:", error);
      Alert.alert("Error", "Failed to sync data. Will retry when online.");
    }

    setLoader(false);
  };

  // Manual refresh handler
  const handleRefresh = async () => {
    setRefreshing(true);
    await loadLocalData();

    if (isOnline && pendingSync.length === 0) {
      await fetchFromSheets();
    }

    setRefreshing(false);
  };

  // Calculate batch totals
  const getBatchTotals = () => {
    const batchData = {};
    collections.forEach((c) => {
      if (!batchData[c.Batch]) {
        batchData[c.Batch] = {
          total: 0,
          dispatched: batches[c.Batch]?.dispatched || false,
        };
      }
      batchData[c.Batch].total += c.quantity;
    });

    // Subtract deductions
    deductions.forEach((d) => {
      if (batchData[d.batch]) {
        batchData[d.batch].total -= d.quantity;
      }
    });

    return batchData;
  };

  // Reset form
  const resetForm = () => {
    setFormData({
      collectorName: COLLECTORS[0],
      arrivalTime: new Date(),
      quantity: "",
      CLR: "",
      FAT: "",
      SNF: "",
      water: "",
      alcohol: ALCOHOL_OPS[2],
      MBRT: "",
      Batch: "",
    });
  };

  // Open edit modal
  const openEditModal = (collection) => {
    setEditingCollection(collection);
    setFormData({
      collectorName: collection.collectorName,
      arrivalTime: new Date(collection.arrivalTime),
      quantity: collection.quantity.toString(),
      CLR: collection.CLR.toString(),
      FAT: collection.FAT.toString(),
      SNF: collection.SNF.toString(),
      water: collection.water.toString(),
      alcohol: collection.alcohol,
      MBRT: collection.MBRT.toString(),
      Batch: collection.Batch,
    });
    setShowEditModal(true);
  };

  const batchTotals = getBatchTotals();

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={[styles.syncButton]}
          onPress={() => {
            if (isOnline) {
              syncPendingData();
            } else {
              Alert.alert("Offline", "Cannot sync while offline");
            }
          }}
        >
          <Text style={styles.syncButtonText}>SYNC</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Milk Collection Tracker</Text>
        <View style={styles.statusBar}>
          <View
            style={[
              styles.statusDot,
              { backgroundColor: isOnline ? "#4CAF50" : "#f44336" },
            ]}
          />
          <Text style={styles.statusText}>
            {isOnline ? "Online" : "Offline"}
          </Text>
          {pendingSync.length > 0 && (
            <Text style={styles.pendingText}>
              ({pendingSync.length} pending)
            </Text>
          )}
        </View>
      </View>

      {/* Tabs */}
      {loader ? (
        <View style={styles.loaderContainer}>
          <Text style={styles.loaderText}>Loading...</Text>
        </View>
      ) : (
        <>
          <View style={styles.tabs}>
            <TouchableOpacity
              style={[styles.tab, activeTab === "batches" && styles.activeTab]}
              onPress={() => setActiveTab("batches")}
            >
              <Text
                style={[
                  styles.tabText,
                  activeTab === "batches" && styles.activeTabText,
                ]}
              >
                Batches
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.tab,
                activeTab === "collections" && styles.activeTab,
              ]}
              onPress={() => setActiveTab("collections")}
            >
              <Text
                style={[
                  styles.tabText,
                  activeTab === "collections" && styles.activeTabText,
                ]}
              >
                Collections
              </Text>
            </TouchableOpacity>
          </View>

          {/* Content */}
          <ScrollView
            style={styles.content}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={handleRefresh}
              />
            }
          >
            {activeTab === "batches" && (
              <View>
                {Object.keys(batchTotals).length === 0 ? (
                  <Text style={styles.emptyText}>No batches yet</Text>
                ) : (
                  Object.entries(batchTotals)
                    .reverse()
                    .map(([batch, data]) => (
                      <View key={batch} style={styles.batchCard}>
                        <View style={styles.batchHeader}>
                          <Text style={styles.batchName}>Batch: {batch}</Text>
                          <View
                            style={[
                              styles.dispatchBadge,
                              {
                                backgroundColor: data.dispatched
                                  ? "#4CAF50"
                                  : "#FF9800",
                              },
                            ]}
                          >
                            <Text style={styles.dispatchText}>
                              {data.dispatched ? "DISPATCHED" : "PENDING"}
                            </Text>
                          </View>
                        </View>
                        <Text style={styles.batchTotal}>
                          {data.total.toFixed(2)} L
                        </Text>

                        {/* Dispatch toggle for batch */}
                        <View style={styles.dispatchRow}>
                          <Text style={styles.dispatchLabel}>
                            Mark as Dispatched:
                          </Text>
                          <Switch
                            disabled={data.dispatched}
                            value={data.dispatched}
                            onValueChange={() => toggleBatchDispatch(batch)}
                          />
                        </View>

                        {data.dispatched ? (
                          ""
                        ) : (
                          <TouchableOpacity
                            style={styles.deductionBtn}
                            onPress={() => {
                              setSelectedBatch(batch);
                              setShowDeductionModal(true);
                            }}
                          >
                            <Text style={styles.deductionBtnText}>
                              Add Deduction
                            </Text>
                          </TouchableOpacity>
                        )}

                        {/* Show deductions for this batch */}
                        {deductions
                          .filter((d) => d.batch === batch)
                          .map((d) => (
                            <View key={d.id} style={styles.deductionItem}>
                              <Text style={styles.deductionText}>
                                -{d.quantity}L: {d.reason}
                              </Text>
                            </View>
                          ))}
                      </View>
                    ))
                )}
              </View>
            )}

            {activeTab === "collections" && (
              <View>
                {collections.length === 0 ? (
                  <Text style={styles.emptyText}>No collections yet</Text>
                ) : (
                  collections.reverse().map((collection) => (
                    <View key={collection.BUID} style={styles.collectionCard}>
                      <View style={styles.collectionHeader}>
                        <Text style={styles.buid}>{collection.BUID}</Text>
                        <TouchableOpacity
                          style={styles.editBtn}
                          onPress={() => openEditModal(collection)}
                        >
                          <Text style={styles.editBtnText}>Edit</Text>
                        </TouchableOpacity>
                      </View>
                      <Text style={styles.collectionDetail}>
                        Collector: {collection.collectorName}
                      </Text>
                      <Text style={styles.collectionDetail}>
                        Batch: {collection.Batch}
                        <Text
                          style={[
                            styles.batchStatus,
                            {
                              color: batches[collection.Batch]?.dispatched
                                ? "#4CAF50"
                                : "#FF9800",
                            },
                          ]}
                        >
                          {" "}
                          (
                          {batches[collection.Batch]?.dispatched
                            ? "DISPATCHED"
                            : "PENDING"}
                          )
                        </Text>
                      </Text>
                      <Text style={styles.collectionDetail}>
                        Quantity: {collection.quantity} L
                      </Text>
                      <Text style={styles.collectionDetail}>
                        Arrival: {formatTime(collection.arrivalTime)}
                      </Text>
                      <Text style={styles.collectionDetail}>
                        FAT: {collection.FAT} | SNF: {collection.SNF} | CLR:{" "}
                        {collection.CLR}
                      </Text>
                    </View>
                  ))
                )}
              </View>
            )}
          </ScrollView>

          {/* Add Button */}
          <TouchableOpacity
            style={styles.fab}
            onPress={() => {
              resetForm();
              setShowAddModal(true);
            }}
          >
            <Text style={styles.fabText}>+</Text>
          </TouchableOpacity>

          {/* Add/Edit Modal */}
          <Modal
            visible={showAddModal || showEditModal}
            animationType="slide"
            transparent={true}
          >
            <View style={styles.modalContainer}>
              <View style={styles.modalContent}>
                <Text style={styles.modalTitle}>
                  {showEditModal ? "Edit Collection" : "New Collection"}
                </Text>

                <ScrollView>
                  <Text style={styles.label}>Collector Name</Text>
                  <View style={styles.pickerContainer}>
                    {COLLECTORS.map((name) => (
                      <TouchableOpacity
                        key={name}
                        style={[
                          styles.pickerItem,
                          formData.collectorName === name &&
                            styles.pickerItemSelected,
                        ]}
                        onPress={() =>
                          setFormData({ ...formData, collectorName: name })
                        }
                      >
                        <Text
                          style={[
                            styles.pickerItemText,
                            formData.collectorName === name &&
                              styles.pickerItemTextSelected,
                          ]}
                        >
                          {name}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <Text style={styles.label}>Arrival Time</Text>
                  <TouchableOpacity
                    style={styles.input}
                    onPress={() => setShowArrivalPicker(true)}
                  >
                    <Text>{formatTime(formData.arrivalTime)}</Text>
                  </TouchableOpacity>
                  {showArrivalPicker && (
                    <DateTimePicker
                      value={formData.arrivalTime}
                      mode="time"
                      display="default"
                      onChange={(event, date) => {
                        setShowArrivalPicker(Platform.OS === "ios");
                        if (date)
                          setFormData({ ...formData, arrivalTime: date });
                      }}
                    />
                  )}

                  <Text style={styles.label}>Quantity (L) *</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={formData.quantity}
                    onChangeText={(text) =>
                      setFormData({ ...formData, quantity: text })
                    }
                    placeholder="Enter quantity"
                  />

                  <Text style={styles.label}>Batch * (E/M-ddmmyy)</Text>
                  <TextInput
                    style={styles.input}
                    value={formData.Batch}
                    onChangeText={(text) =>
                      setFormData({ ...formData, Batch: text })
                    }
                    placeholder="Enter batch name"
                  />

                  <Text style={styles.label}>CLR</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={formData.CLR}
                    onChangeText={(text) =>
                      setFormData({ ...formData, CLR: text })
                    }
                    placeholder="Enter CLR"
                  />

                  <Text style={styles.label}>FAT</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={formData.FAT}
                    onChangeText={(text) =>
                      setFormData({ ...formData, FAT: text })
                    }
                    placeholder="Enter FAT"
                  />

                  <Text style={styles.label}>SNF</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={formData.SNF}
                    onChangeText={(text) =>
                      setFormData({ ...formData, SNF: text })
                    }
                    placeholder="Enter SNF"
                  />

                  <Text style={styles.label}>Water</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={formData.water}
                    onChangeText={(text) =>
                      setFormData({ ...formData, water: text })
                    }
                    placeholder="Enter water"
                  />

                  <Text style={styles.label}>Alcohol Test</Text>
                  <View style={styles.pickerContainer}>
                    {ALCOHOL_OPS.map((option) => (
                      <TouchableOpacity
                        key={option}
                        style={[
                          styles.pickerItem,
                          formData.alcohol === option &&
                            styles.pickerItemSelected,
                        ]}
                        onPress={() =>
                          setFormData({ ...formData, alcohol: option })
                        }
                      >
                        <Text
                          style={[
                            styles.pickerItemText,
                            formData.alcohol === option &&
                              styles.pickerItemTextSelected,
                          ]}
                        >
                          {option}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <Text style={styles.label}>MBRT Hours</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={formData.MBRT}
                    onChangeText={(text) =>
                      setFormData({ ...formData, MBRT: text })
                    }
                    placeholder="Enter MBRT"
                  />
                </ScrollView>

                <View style={styles.modalButtons}>
                  <TouchableOpacity
                    style={[styles.modalBtn, styles.cancelBtn]}
                    onPress={() => {
                      setShowAddModal(false);
                      setShowEditModal(false);
                      setEditingCollection(null);
                      resetForm();
                    }}
                  >
                    <Text style={styles.cancelBtnText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.modalBtn, styles.saveBtn]}
                    onPress={
                      showEditModal ? handleEditCollection : handleAddCollection
                    }
                  >
                    <Text style={styles.saveBtnText}>
                      {showEditModal ? "Update" : "Add"}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </Modal>

          {/* Deduction Modal */}
          <Modal
            visible={showDeductionModal}
            animationType="slide"
            transparent={true}
          >
            <View style={styles.modalContainer}>
              <View style={styles.modalContent}>
                <Text style={styles.modalTitle}>
                  Add Deduction - {selectedBatch}
                </Text>

                <Text style={styles.label}>Reason *</Text>
                <TextInput
                  style={styles.input}
                  value={deductionForm.reason}
                  onChangeText={(text) =>
                    setDeductionForm({ ...deductionForm, reason: text })
                  }
                  placeholder="e.g., Lab sample, Spillage"
                />

                <Text style={styles.label}>Quantity (L) *</Text>
                <TextInput
                  style={styles.input}
                  keyboardType="numeric"
                  value={deductionForm.quantity}
                  onChangeText={(text) =>
                    setDeductionForm({ ...deductionForm, quantity: text })
                  }
                  placeholder="Enter quantity"
                />

                <View style={styles.modalButtons}>
                  <TouchableOpacity
                    style={[styles.modalBtn, styles.cancelBtn]}
                    onPress={() => {
                      setShowDeductionModal(false);
                      setSelectedBatch(null);
                      setDeductionForm({ reason: "", quantity: "" });
                    }}
                  >
                    <Text style={styles.cancelBtnText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.modalBtn, styles.saveBtn]}
                    onPress={handleAddDeduction}
                  >
                    <Text style={styles.saveBtnText}>Add</Text>
                  </TouchableOpacity>
                </View>
              </View>
            </View>
          </Modal>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: "#f5f5f5",
  },
  header: {
    backgroundColor: "#2196F3",
    padding: 20,
    paddingTop: 50,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: "bold",
    color: "#fff",
    marginBottom: 8,
  },
  statusBar: {
    flexDirection: "row",
    alignItems: "center",
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 8,
  },
  statusText: {
    color: "#fff",
    fontSize: 14,
  },
  pendingText: {
    color: "#fff",
    fontSize: 12,
    marginLeft: 8,
  },
  tabs: {
    flexDirection: "row",
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#e0e0e0",
  },
  tab: {
    flex: 1,
    padding: 16,
    alignItems: "center",
  },
  activeTab: {
    borderBottomWidth: 3,
    borderBottomColor: "#2196F3",
  },
  tabText: {
    fontSize: 16,
    color: "#666",
  },
  activeTabText: {
    color: "#2196F3",
    fontWeight: "bold",
  },
  content: {
    flex: 1,
    padding: 16,
  },
  emptyText: {
    textAlign: "center",
    color: "#999",
    fontSize: 16,
    marginTop: 40,
  },
  batchCard: {
    backgroundColor: "#fff",
    borderRadius: 8,
    padding: 16,
    marginBottom: 12,
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  batchHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  batchName: {
    fontSize: 18,
    fontWeight: "bold",
  },
  dispatchBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  dispatchText: {
    color: "#fff",
    fontSize: 12,
    fontWeight: "bold",
  },
  batchTotal: {
    fontSize: 32,
    fontWeight: "bold",
    color: "#2196F3",
    marginBottom: 12,
  },
  dispatchRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: "#e0e0e0",
  },
  dispatchLabel: {
    fontSize: 16,
    fontWeight: "600",
    color: "#333",
  },
  deductionBtn: {
    backgroundColor: "#FF9800",
    padding: 10,
    borderRadius: 6,
    alignItems: "center",
    marginTop: 8,
  },
  deductionBtnText: {
    color: "#fff",
    fontWeight: "bold",
  },
  deductionItem: {
    backgroundColor: "#fff3e0",
    padding: 8,
    borderRadius: 4,
    marginTop: 8,
    borderLeftWidth: 3,
    borderLeftColor: "#FF9800",
  },
  deductionText: {
    color: "#666",
    fontSize: 14,
  },
  collectionCard: {
    backgroundColor: "#fff",
    borderRadius: 8,
    padding: 16,
    marginBottom: 12,
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  collectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  buid: {
    fontSize: 16,
    fontWeight: "bold",
    color: "#2196F3",
  },
  editBtn: {
    backgroundColor: "#4CAF50",
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 6,
  },
  editBtnText: {
    color: "#fff",
    fontWeight: "bold",
  },
  collectionDetail: {
    fontSize: 14,
    color: "#666",
    marginBottom: 4,
  },
  batchStatus: {
    fontWeight: "bold",
    fontSize: 12,
  },
  fab: {
    position: "absolute",
    right: 20,
    bottom: 20,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: "#2196F3",
    justifyContent: "center",
    alignItems: "center",
    elevation: 5,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
  },
  fabText: {
    fontSize: 32,
    color: "#fff",
    fontWeight: "bold",
  },
  modalContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "rgba(0,0,0,0.5)",
  },
  modalContent: {
    backgroundColor: "#fff",
    borderRadius: 12,
    padding: 20,
    width: "90%",
    maxHeight: "80%",
  },
  modalTitle: {
    fontSize: 22,
    fontWeight: "bold",
    marginBottom: 20,
    color: "#333",
  },
  label: {
    fontSize: 14,
    fontWeight: "600",
    color: "#666",
    marginTop: 12,
    marginBottom: 6,
  },
  input: {
    backgroundColor: "#f5f5f5",
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    borderWidth: 1,
    borderColor: "#e0e0e0",
  },
  pickerContainer: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  pickerItem: {
    backgroundColor: "#f5f5f5",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#e0e0e0",
  },
  pickerItemSelected: {
    backgroundColor: "#2196F3",
    borderColor: "#2196F3",
  },
  pickerItemText: {
    color: "#666",
    fontSize: 14,
  },
  pickerItemTextSelected: {
    color: "#fff",
    fontWeight: "bold",
  },
  switchRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 12,
    marginBottom: 12,
  },
  modalButtons: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 20,
    gap: 12,
  },
  modalBtn: {
    flex: 1,
    padding: 14,
    borderRadius: 8,
    alignItems: "center",
  },
  syncButton: {
    position: "absolute",
    right: 20,
    top: 50,
    zIndex: 10,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: "#FF5252",
    justifyContent: "center",
    alignItems: "center",
    elevation: 3,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
  },
  syncButtonText: {
    fontSize: 14,
    color: "#fff",
    fontWeight: "bold",
  },
  cancelBtn: {
    backgroundColor: "#f5f5f5",
    borderWidth: 1,
    borderColor: "#e0e0e0",
  },
  cancelBtnText: {
    color: "#666",
    fontWeight: "bold",
    fontSize: 16,
  },
  saveBtn: {
    backgroundColor: "#2196F3",
  },
  saveBtnText: {
    color: "#fff",
    fontWeight: "bold",
    fontSize: 16,
  },
  loaderContainer: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: "#f5f5f5",
  },
  loaderText: {
    fontSize: 18,
    color: "#666",
    marginTop: 10,
  },
});
