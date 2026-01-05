require("dotenv").config();
const express = require("express");
const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const cors = require("cors");
const jwt = require("jsonwebtoken");
const Manufacturer = require("./models/Manufacturer");
const Product  = require("./models/Product");
const authMiddleware = require("./Authmidlerware");
const Factory = require("./models/Factory");

const app = express();

// Middleware
app.use(express.json());
app.use(cors());

// MongoDB Connection
mongoose
  .connect(process.env.MONGODB_URI )
  .then(() => console.log("MongoDB Connected"))
  .catch((err) => console.error(err));

// ---------------- SIGNUP API ----------------
app.post("/api/manufacturer/signup", async (req, res) => {
  try {
    const { companyName, location, gst, contact, password, email } = req.body;

    // Basic validation
    if (!companyName || !location || !password || !email) {
      return res.status(400).json({
        success: false,
        message: "Company name, location, email and password are required",
      });
    }

    // Check existing manufacturer by company name, email, or GST
    const existingManufacturer = await Manufacturer.findOne({
      $or: [
        { companyName: companyName.trim() },
        { email: email.toLowerCase().trim() },
        gst ? { gst: gst.trim() } : null,
      ].filter(Boolean),
    });

    if (existingManufacturer) {
      return res.status(409).json({
        success: false,
        message: "Manufacturer already registered with this company, email, or GST",
      });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Create manufacturer
    const manufacturer = await Manufacturer.create({
      companyName: companyName.trim(),
      location: location.trim(),
      email: email.toLowerCase().trim(),
      gst: gst?.trim(),
      contact: contact?.trim(),
      password: hashedPassword,
    });

    res.status(201).json({
      success: true,
      message: "Manufacturer account created successfully",
      data: {
        id: manufacturer._id,
        companyName: manufacturer.companyName,
        location: manufacturer.location,
        email: manufacturer.email,
        gst: manufacturer.gst,
        contact: manufacturer.contact,
      },
    });
  } catch (error) {
    console.error("Manufacturer signup error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
});
app.post("/api/manufacturer/login", async (req, res) => {
  try {
    const { email, password } = req.body;

    // Validation
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    // Find manufacturer by email
    const manufacturer = await Manufacturer.findOne({
      email: email.toLowerCase().trim(),
    });

    if (!manufacturer) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // Compare password
    const isMatch = await bcrypt.compare(password, manufacturer.password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    // Generate JWT
    const token = jwt.sign(
      {
        id: manufacturer._id,
        role: "manufacturer",
      },
      "BANNU9",
      { expiresIn: "7d" }
    );

    res.status(200).json({
      success: true,
      message: "Login successful",
      token,
      manufacturer: {
        id: manufacturer._id,
        companyName: manufacturer.companyName,
        email: manufacturer.email,
        location: manufacturer.location,
      },
    });
  } catch (error) {
    console.error("Manufacturer login error:", error);
    res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
});

app.post("/api/products", authMiddleware, async (req, res) => {
  try {
    // Role check
    if (req.user.role !== "manufacturer") {
      return res.status(403).json({
        success: false,
        message: "Access denied",
      });
    }

    const {
      name,
      category,
      sku,
      description,
      price,
      quantity,
      availability,
      color,
      material,
      size,
      weight,
      location,
      image,
      galleryImages,
    } = req.body;

    // Required fields
    if (!name || !category || price === undefined) {
      return res.status(400).json({
        success: false,
        message: "Name, category, and price are required",
      });
    }

    if (price <= 0) {
      return res.status(400).json({
        success: false,
        message: "Price must be greater than 0",
      });
    }

    if (quantity !== undefined && quantity < 0) {
      return res.status(400).json({
        success: false,
        message: "Quantity cannot be negative",
      });
    }

    // Optional: SKU check
    if (sku) {
      const existingSku = await Product.findOne({ sku });
      if (existingSku) {
        return res.status(409).json({
          success: false,
          message: "SKU already exists",
        });
      }
    }

    // Auto availability logic
    const finalQuantity = quantity ? parseInt(quantity) : 0;
    const finalAvailability =
      availability ||
      (finalQuantity > 0 ? "In Stock" : "Out of Stock");

    const product = await Product.create({
      manufacturer: req.user.id,
      name: name.trim(),
      category: category.trim(),
      sku: sku?.trim(),
      description: description?.trim(),
      price: parseFloat(price),
      quantity: finalQuantity,
      availability: finalAvailability,
      color: color?.trim(),
      material: material?.trim(),
      size: size?.trim(),
      weight: weight?.trim(),
      location: location?.trim(),
      image:
        image?.trim() ||
        "https://via.placeholder.com/300x300?text=No+Image",
      galleryImages: Array.isArray(galleryImages) ? galleryImages : [],
    });

    res.status(201).json({
      success: true,
      message: "Product created successfully",
      product,
    });
  } catch (err) {
    console.error("Create product error:", err);

    if (err.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "Duplicate key error",
      });
    }

    res.status(500).json({
      success: false,
      message: "Server error",
    });
  }
});


app.get("/api/products", authMiddleware, async (req, res) => {
  try {
    const products = await Product.find({
      manufacturer: req.user.id,
    }).sort({ createdAt: -1 });

    res.json({ success: true, products });
  } catch (err) {
    console.error("Get products error:", err);
    res.status(500).json({ 
      success: false, 
      message: "Failed to fetch products" 
    });
  }
});

app.get("/api/products/:id", authMiddleware, async (req, res) => {
  try {
    const product = await Product.findOne({
      _id: req.params.id,
      manufacturer: req.user.id,
    });

    if (!product) {
      return res.status(404).json({ 
        success: false,
        message: "Product not found" 
      });
    }

    res.json({ success: true, product });
  } catch (err) {
    console.error("Get product error:", err);
    res.status(500).json({ 
      success: false,
      message: "Server error" 
    });
  }
});

app.put("/api/products/:id", authMiddleware, async (req, res) => {
  try {
    const { 
      name, category, sku, description, price, quantity, 
      availability, color, material, size, weight, location, 
      image, galleryImages 
    } = req.body;

    // Validate price if provided
    if (price !== undefined && price <= 0) {
      return res.status(400).json({
        success: false,
        message: "Price must be greater than 0",
      });
    }

    // Validate quantity if provided
    if (quantity !== undefined && quantity < 0) {
      return res.status(400).json({
        success: false,
        message: "Quantity cannot be negative",
      });
    }

    // Check SKU uniqueness if updating SKU
    if (sku) {
      const existingProduct = await Product.findOne({
        sku: sku.trim(),
        manufacturer: req.user.id,
        _id: { $ne: req.params.id }
      });
      if (existingProduct) {
        return res.status(409).json({
          success: false,
          message: "SKU already exists in your catalogue",
        });
      }
    }

    const updateData = {
      ...(name && { name: name.trim() }),
      ...(category && { category: category.trim() }),
      ...(sku && { sku: sku.trim() }),
      ...(description && { description: description.trim() }),
      ...(price && { price: parseFloat(price) }),
      ...(quantity !== undefined && { quantity: parseInt(quantity) }),
      ...(availability && { availability }),
      ...(color && { color: color.trim() }),
      ...(material && { material: material.trim() }),
      ...(size && { size: size.trim() }),
      ...(weight && { weight: weight.trim() }),
      ...(location && { location: location.trim() }),
      ...(image && { image: image.trim() }),
      ...(galleryImages && { galleryImages })
    };

    const product = await Product.findOneAndUpdate(
      { _id: req.params.id, manufacturer: req.user.id },
      updateData,
      { new: true, runValidators: true }
    );

    if (!product) {
      return res.status(404).json({ 
        success: false,
        message: "Product not found or access denied" 
      });
    }

    res.json({ 
      success: true, 
      message: "Product updated successfully",
      product 
    });
  } catch (err) {
    console.error("Update product error:", err);
    
    if (err.code === 11000) {
      return res.status(409).json({
        success: false,
        message: "SKU already exists",
      });
    }
    
    res.status(500).json({ 
      success: false,
      message: "Failed to update product" 
    });
  }
});

app.delete("/api/products/:id", authMiddleware, async (req, res) => {
  try {
    const product = await Product.findOneAndDelete({
      _id: req.params.id,
      manufacturer: req.user.id,
    });

    if (!product) {
      return res.status(404).json({ 
        success: false,
        message: "Product not found or access denied" 
      });
    }

    res.json({ 
      success: true, 
      message: "Product deleted successfully" 
    });
  } catch (err) {
    console.error("Delete product error:", err);
    res.status(500).json({ 
      success: false,
      message: "Failed to delete product" 
    });
  }
});

app.get("/api/factories", authMiddleware, async (req, res) => {
  try {
    const factories = await Factory.find({ manufacturer: req.user.id });
    res.json({ success: true, factories });
  } catch (err) {
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// POST add new factory
app.post("/api/factories", authMiddleware, async (req, res) => {
  try {
    const { name, location, capacity, manager } = req.body;
    if (!name || !location) {
      return res.status(400).json({ success: false, message: "Name and location are required" });
    }

    const factory = await Factory.create({
      manufacturer: req.user.id,
      name,
      location,
      capacity,
      manager,
    });

    res.status(201).json({ success: true, factory });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// PUT edit factory
app.put("/api/factories/:id", authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { name, location, capacity, manager } = req.body;

    const factory = await Factory.findOne({ _id: id, manufacturer: req.user.id });
    if (!factory) return res.status(404).json({ success: false, message: "Factory not found" });

    factory.name = name ?? factory.name;
    factory.location = location ?? factory.location;
    factory.capacity = capacity ?? factory.capacity;
    factory.manager = manager ?? factory.manager;

    await factory.save();
    res.json({ success: true, factory });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

// DELETE factory
app.delete("/api/factories/:id", authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const factory = await Factory.findOneAndDelete({ _id: id, manufacturer: req.user.id });
    if (!factory) return res.status(404).json({ success: false, message: "Factory not found" });

    res.json({ success: true, message: "Factory deleted" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ success: false, message: "Server error" });
  }
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
