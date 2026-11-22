import { useMemo, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";
import { showToast } from "../../src/native/toast";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as ImagePicker from "expo-image-picker";
import * as api from "../../src/features/vendor/api/vendor";
import type {
  AvailabilityStatus,
  CreateMasterProductInput,
  MasterProduct,
} from "../../src/features/vendor/model";
import { discountPercent } from "../../src/features/vendor/rules";
import {
  ActionButton,
  Card,
  ErrorNote,
  Field,
  Loading,
  palette,
  Screen,
  Section,
  Tag,
  TopBar,
  useVendorMutation,
} from "../../src/native/ui";
import { router } from "expo-router";

export default function AddProductScreen() {
  const queryClient = useQueryClient();
  const master = useQuery({
    queryKey: ["vendor", "master-products"],
    queryFn: api.getMasterProducts,
    staleTime: 300_000,
  });
  const categories = useQuery({
    queryKey: ["vendor", "categories"],
    queryFn: api.getCategories,
    staleTime: 300_000,
  });
  const units = useQuery({
    queryKey: ["vendor", "units"],
    queryFn: api.getUnits,
    staleTime: 300_000,
  });
  const products = useQuery({ queryKey: ["vendor", "products"], queryFn: api.getStoreProducts });
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<MasterProduct | null>(null);
  const [addingToCatalog, setAddingToCatalog] = useState(false);
  const [name, setName] = useState("");
  const [sku, setSku] = useState(
    () =>
      `VND-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
  );
  const [categoryId, setCategoryId] = useState("");
  const [unitId, setUnitId] = useState("");
  const [unitValue, setUnitValue] = useState("");
  const [gstRate, setGstRate] = useState("");
  const [description, setDescription] = useState("");
  const [barcode, setBarcode] = useState("");
  const [hsnCode, setHsnCode] = useState("");
  const [manualError, setManualError] = useState<string | null>(null);
  const [mrp, setMrp] = useState("");
  const [price, setPrice] = useState("");
  const [stock, setStock] = useState("");
  const [availability, setAvailability] = useState<AvailabilityStatus>("AVAILABLE");
  const [trackInventory, setTrackInventory] = useState(true);
  const [featured, setFeatured] = useState(false);
  const [photo, setPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const createMaster = useVendorMutation(
    (input: CreateMasterProductInput) => api.createMasterProduct(input),
    "Product added to the shared catalogue",
  );
  const create = useVendorMutation(async () => {
    if (!picked) throw new Error("Choose a catalogue product first.");
    const product = await api.createStoreProduct({
      masterProductId: picked.id,
      mrp: Number(mrp),
      sellingPrice: Number(price),
      availabilityStatus: availability,
      trackInventory,
      isFeatured: featured,
    });
    if (trackInventory)
      await api.createInventory({ storeProductId: product.id, stockQuantity: Number(stock) || 0 });
    if (photo) {
      try {
        await api.uploadStoreProductImage(product.id, {
          uri: photo.uri,
          fileName: photo.fileName,
          ...(photo.file ? { file: photo.file } : {}),
        });
      } catch (error) {
        await queryClient.invalidateQueries({ queryKey: ["vendor", "products"] });
        router.replace(`/products/${product.id}`);
        const message = error instanceof Error ? error.message : "Unknown upload error";
        throw new Error(
          `The product was added, but its photo was not uploaded. Try again from product details. ${message}`,
        );
      }
    }
    return product;
  }, "Product added to your store");

  const alreadyListed = useMemo(
    () => new Set((products.data ?? []).map((product) => product.masterProductId)),
    [products.data],
  );
  const categoryNames = new Map(
    (categories.data ?? []).map((category) => [category.id, category.name]),
  );
  const options = (master.data ?? [])
    .filter((item) => item.status === "ACTIVE" && !alreadyListed.has(item.id))
    .filter(
      (item) => !search || `${item.name} ${item.sku}`.toLowerCase().includes(search.toLowerCase()),
    );
  const discount = discountPercent(Number(mrp), Number(price));
  const statuses: AvailabilityStatus[] = ["AVAILABLE", "OUT_OF_STOCK", "HIDDEN", "DISCONTINUED"];
  const submitMasterProduct = () => {
    const parsedUnitValue = Number(unitValue);
    const parsedGstRate = Number(gstRate);
    if (!name.trim()) return setManualError("Enter a product name.");
    if (!sku.trim()) return setManualError("Enter a SKU for this catalogue product.");
    if (!categoryId) return setManualError("Choose a category.");
    if (!unitId) return setManualError("Choose a unit.");
    if (
      !unitValue.trim() ||
      !/^\d+(\.\d{0,2})?$/.test(unitValue.trim()) ||
      !Number.isFinite(parsedUnitValue) ||
      parsedUnitValue < 0
    )
      return setManualError("Enter a valid pack size.");
    if (
      !gstRate.trim() ||
      !/^\d+(\.\d{0,2})?$/.test(gstRate.trim()) ||
      !Number.isFinite(parsedGstRate) ||
      parsedGstRate < 0 ||
      parsedGstRate > 100
    )
      return setManualError("Enter a GST rate between 0 and 100.");

    setManualError(null);
    createMaster.mutate(
      {
        name: name.trim(),
        sku: sku.trim(),
        categoryId,
        unitId,
        unitValue: parsedUnitValue,
        gstRate: parsedGstRate,
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(barcode.trim() ? { barcode: barcode.trim() } : {}),
        ...(hsnCode.trim() ? { hsnCode: hsnCode.trim() } : {}),
      },
      {
        onSuccess: (product) => {
          setPicked(product);
          setAddingToCatalog(false);
        },
      },
    );
  };

  return (
    <Screen>
      <TopBar
        title={picked ? "Set your price" : "Add product"}
        subtitle={picked?.name ?? "Choose from the aasPass catalogue"}
        back
        backFallback="/(tabs)/products"
      />
      {picked ? (
        <>
          <Section>
            <Card style={{ marginBottom: 12, backgroundColor: "#EDF5EF" }}>
              <Text style={{ color: palette.ink, fontSize: 14, fontWeight: "800" }}>
                {picked.name}
              </Text>
              <Text style={{ marginTop: 4, color: palette.muted, fontSize: 12 }}>
                {picked.unitValue} · {picked.sku} · GST {picked.gstRate}%
              </Text>
              <Pressable onPress={() => setPicked(null)}>
                <Text
                  style={{ marginTop: 9, color: palette.primary, fontSize: 12, fontWeight: "800" }}
                >
                  Choose a different product
                </Text>
              </Pressable>
            </Card>
            <Card style={{ marginBottom: 12 }}>
              <Text style={{ color: palette.ink, fontSize: 13, fontWeight: "800" }}>
                Product photo
              </Text>
              <Text style={{ marginTop: 4, marginBottom: 10, color: palette.muted, fontSize: 11 }}>
                Optional · JPEG, PNG, or WebP · up to 5 MB
              </Text>
              {photo ? (
                <Image
                  source={{ uri: photo.uri }}
                  style={{ width: 120, height: 120, borderRadius: 10, marginBottom: 10 }}
                />
              ) : null}
              <ActionButton
                title={photo ? "Choose a different photo" : "Choose photo"}
                secondary
                onPress={async () => {
                  try {
                    const result = await ImagePicker.launchImageLibraryAsync({
                      mediaTypes: ["images"],
                      allowsEditing: true,
                      aspect: [1, 1],
                      quality: 0.85,
                    });
                    if (!result.canceled) setPhoto(result.assets[0] ?? null);
                  } catch (error) {
                    showToast(
                      error instanceof Error
                        ? error.message
                        : "The photo library could not be opened.",
                      { tone: "error", title: "Could not open photos" },
                    );
                  }
                }}
              />
            </Card>
            <View style={{ flexDirection: "row", gap: 10 }}>
              <View style={{ flex: 1 }}>
                <Field
                  label="MRP (₹)"
                  keyboardType="decimal-pad"
                  value={mrp}
                  onChangeText={setMrp}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Field
                  label="Your price (₹)"
                  keyboardType="decimal-pad"
                  value={price}
                  onChangeText={setPrice}
                />
              </View>
            </View>
            {discount > 0 ? (
              <Text
                style={{
                  marginBottom: 12,
                  color: palette.primary,
                  fontSize: 12,
                  fontWeight: "700",
                }}
              >
                Customers see {discount}% off
              </Text>
            ) : null}
            <Text style={styles.label}>Availability</Text>
            <View style={styles.wrap}>
              {statuses.map((status) => (
                <Pressable key={status} onPress={() => setAvailability(status)}>
                  <Tag
                    text={status.replaceAll("_", " ")}
                    tone={availability === status ? "green" : "neutral"}
                  />
                </Pressable>
              ))}
            </View>
            <Toggle
              title="Track stock"
              subtitle="Count units in and out"
              value={trackInventory}
              onPress={() => setTrackInventory((value) => !value)}
            />
            <Toggle
              title="Featured"
              subtitle="Show near the top of your store"
              value={featured}
              onPress={() => setFeatured((value) => !value)}
            />
            {trackInventory ? (
              <Field
                label="Opening stock (units)"
                keyboardType="numeric"
                value={stock}
                onChangeText={(value) => setStock(value.replace(/\D/g, ""))}
              />
            ) : null}
            <ActionButton
              title={create.isPending ? "Adding…" : "Add to my store"}
              disabled={create.isPending}
              onPress={() =>
                create.mutate(undefined, { onSuccess: () => router.replace("/(tabs)/products") })
              }
            />
          </Section>
        </>
      ) : addingToCatalog ? (
        <Section title="New catalogue product">
          <Card style={{ marginBottom: 12, backgroundColor: "#EDF5EF" }}>
            <Text style={{ color: palette.ink, fontSize: 13, fontWeight: "800" }}>
              Shared aasPass catalogue
            </Text>
            <Text style={{ marginTop: 4, color: palette.muted, fontSize: 12 }}>
              This product will be added to the shared catalogue and may be available to other
              stores.
            </Text>
          </Card>
          {categories.isLoading || units.isLoading ? (
            <Loading />
          ) : categories.error ? (
            <ErrorNote message={categories.error.message} />
          ) : units.error ? (
            <ErrorNote message={units.error.message} />
          ) : (
            <>
              <Field label="Product name" value={name} onChangeText={setName} maxLength={200} />
              <Field label="SKU" value={sku} onChangeText={setSku} maxLength={100} />
              <Text style={{ marginTop: -7, marginBottom: 12, color: palette.muted, fontSize: 11 }}>
                A unique catalogue code was generated; you can change it.
              </Text>
              <Text style={styles.label}>Category</Text>
              <View style={styles.wrap}>
                {(categories.data ?? []).map((category) => (
                  <Pressable key={category.id} onPress={() => setCategoryId(category.id)}>
                    <Tag
                      text={category.name}
                      tone={categoryId === category.id ? "green" : "neutral"}
                    />
                  </Pressable>
                ))}
              </View>
              <Text style={styles.label}>Unit</Text>
              <View style={styles.wrap}>
                {(units.data ?? []).map((unit) => (
                  <Pressable key={unit.id} onPress={() => setUnitId(unit.id)}>
                    <Tag text={unit.name} tone={unitId === unit.id ? "green" : "neutral"} />
                  </Pressable>
                ))}
              </View>
              <View style={{ flexDirection: "row", gap: 10 }}>
                <View style={{ flex: 1 }}>
                  <Field
                    label="Pack size"
                    keyboardType="decimal-pad"
                    value={unitValue}
                    onChangeText={setUnitValue}
                    placeholder="e.g. 500"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Field
                    label="GST rate (%)"
                    keyboardType="decimal-pad"
                    value={gstRate}
                    onChangeText={setGstRate}
                    placeholder="e.g. 5"
                  />
                </View>
              </View>
              <Field
                label="Description (optional)"
                value={description}
                onChangeText={setDescription}
                multiline
                maxLength={2000}
              />
              <Field
                label="Barcode (optional)"
                value={barcode}
                onChangeText={setBarcode}
                maxLength={100}
              />
              <Field
                label="HSN code (optional)"
                value={hsnCode}
                onChangeText={setHsnCode}
                maxLength={20}
              />
              {manualError ? <ErrorNote message={manualError} /> : null}
              <ActionButton
                title={createMaster.isPending ? "Adding to catalogue…" : "Continue"}
                disabled={createMaster.isPending}
                onPress={submitMasterProduct}
              />
              <View style={{ marginTop: 8 }}>
                <ActionButton
                  title="Back to catalogue search"
                  secondary
                  disabled={createMaster.isPending}
                  onPress={() => setAddingToCatalog(false)}
                />
              </View>
            </>
          )}
        </Section>
      ) : (
        <Section>
          <Field
            label="Search catalogue"
            placeholder="Search name or code"
            value={search}
            onChangeText={setSearch}
          />
          <View style={{ marginBottom: 12 }}>
            <ActionButton
              title="Can't find it? Add a product manually"
              secondary
              onPress={() => setAddingToCatalog(true)}
            />
          </View>
          {products.isLoading ? (
            <Loading />
          ) : products.error ? (
            <ErrorNote message={products.error.message} />
          ) : (
            <View style={{ gap: 8 }}>
              {options.map((item) => (
                <Pressable key={item.id} onPress={() => setPicked(item)}>
                  <Card
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: palette.ink, fontSize: 14, fontWeight: "800" }}>
                        {item.name}
                      </Text>
                      <Text style={{ marginTop: 3, color: palette.muted, fontSize: 11 }}>
                        {item.unitValue} · {categoryNames.get(item.categoryId) ?? "Catalogue"}
                      </Text>
                    </View>
                    <Text style={{ color: palette.primary, fontSize: 12, fontWeight: "800" }}>
                      Select
                    </Text>
                  </Card>
                </Pressable>
              ))}
              {!options.length ? (
                <Text style={{ padding: 20, color: palette.muted, textAlign: "center" }}>
                  Nothing left to add for this search.
                </Text>
              ) : null}
            </View>
          )}
          {master.isLoading ? (
            <Loading />
          ) : master.error ? (
            <ErrorNote message={master.error.message} />
          ) : null}
        </Section>
      )}
    </Screen>
  );
}

function Toggle({
  title,
  subtitle,
  value,
  onPress,
}: {
  title: string;
  subtitle: string;
  value: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={{
        minHeight: 58,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        marginVertical: 6,
        padding: 11,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: palette.border,
        backgroundColor: "#fff",
      }}
    >
      <View>
        <Text style={{ color: palette.ink, fontSize: 13, fontWeight: "800" }}>{title}</Text>
        <Text style={{ marginTop: 3, color: palette.muted, fontSize: 11 }}>{subtitle}</Text>
      </View>
      <Tag text={value ? "On" : "Off"} tone={value ? "green" : "neutral"} />
    </Pressable>
  );
}

const styles = {
  label: { marginBottom: 8, color: palette.ink, fontSize: 13, fontWeight: "800" as const },
  wrap: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: 7, marginBottom: 10 },
};
