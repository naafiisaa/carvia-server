 const express = require("express");

const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
const dotenv = require("dotenv");
const admin = require("firebase-admin");

dotenv.config();
const app = express();
const PORT = process.env.PORT || 5000;

// index.js or app.js (Express backend)
const cors = require("cors");
app.use(cors({
  origin: "http://localhost:5178", 
  origin: "https://food-hub-e45cc.web.app", 
  // https://food-hub-e45cc.web.app/
  credentials: true
}));
;
app.use(express.json());

// Firebase Admin SDK
const serviceAccount = require("./admin-key.json");
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount),
});

// MongoDB
const client = new MongoClient(process.env.MONGODB_URI);


// Middleware to verify Firebase token 

const verifyFirebaseToken = async (req, res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Unauthorized: No token provided" });
  }

  const idToken = authHeader.split(" ")[1];
  try {
    const decodedToken = await admin.auth().verifyIdToken(idToken);
    req.firebaseUser = decodedToken;
    next();
  } catch (error) {
    return res.status(401).json({ message: "Unauthorized: Invalid token" });
  }
};

async function run() {
  try {
    await client.connect();
    const db = client.db("carvia");
    const carsCollection = db.collection("cars");
     const bookingsCollection = db.collection("bookings");
     const userCollection = client.db("carvia").collection("users");


    const verifyAdmin = async (req, res, next) => {
      const user = await userCollection.findOne({ email: req.firebaseUser.email });
      if (user?.role === "admin") return next();
      return res.status(403).send({ msg: "unauthorized" });
    };

    // Routes

    app.get("/", (req, res) => {
      res.send({ msg: "Server running 🎉" });
    });

    app.post("/add-car", verifyFirebaseToken, async (req, res) => {
  const {
    carModel,
    pricePerDay,
    availability,
    registrationNumber,
    features,
    description,
    imageUrl,
    location,
  } = req.body;

  if (!carModel || !pricePerDay || !registrationNumber) {
    return res.status(400).json({ message: "Missing required fields" });
  }

  const carData = {
    carModel,
    pricePerDay,
    availability: availability ?? "available",
    registrationNumber,
    features: features ?? [],
    description,
    imageUrl,
    location,
    bookingCount: 0,
    ownerEmail: req.firebaseUser.email,
    createdAt: new Date(),
    status: "available",
  };

  try {
    const result = await carsCollection.insertOne(carData);
    res.status(201).json({ message: "Car added successfully", result });
  } catch (error) {
    console.error("Error adding car:", error);
    res.status(500).json({ message: "Server error" });
  }
});
app.post("/bookings", verifyFirebaseToken, async (req, res) => {
  try {
    const { carId, location, bookingDate } = req.body;

    if (!carId || !location || !bookingDate) {
      return res.status(400).json({ message: "Missing required fields" });
    }

    const bookingData = {
      carId,
      location,
      bookingDate: new Date(bookingDate),
      userEmail: req.firebaseUser.email,
      userName: req.firebaseUser.name || "Anonymous",
    };

    // Check if car is already booked
    const car = await carsCollection.findOne({ _id: new ObjectId(carId) });
    if (!car) {
      return res.status(404).json({ message: "Car not found" });
    }

    if (car.status === "unavailable") {
      return res.status(400).json({ message: "Car is already booked" });
    }

    // Insert booking
    const result = await bookingsCollection.insertOne(bookingData);


   // ✅ Update car status to 'unavailable' and increment bookingCount
await carsCollection.updateOne(
  { _id: new ObjectId(carId) },
  { $inc: { bookingCount: 1 },
    $set: {
      status: "unavailable",
      availability: "unavailable", // <- 🔥 Add this
    },
  }
);


    res.status(201).json({ message: "Booking successful", result });
  } catch (error) {
    console.error("Booking error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});



// In your Express backend
app.get('/cars', async (req, res) => {
  try {
    const cars = await carsCollection.find().toArray();
    res.send(cars);
  } catch (err) {
    res.status(500).send({ error: 'Failed to fetch cars' });
  }
});

    app.get("/available-cars", async (req, res) => {
      const data = await carsCollection.find({ status: "available" }).toArray();
      res.send(data);
    });

   app.get("/featured-cars", async (req, res) => {
  const data = await carsCollection
    .find() // ✅ no status filter
    .sort({ createdAt: -1 })
    .limit(16)
    .toArray();
  res.send(data);
});

    app.post("/add-user", async (req, res) => {
  const { email, role, loginCount } = req.body;

  if (!email) {
    return res.status(400).json({ message: "Email is required" });
  }

  const existingUser = await userCollection.findOne({ email });

  if (existingUser) {
    return res.status(200).json({ message: "User already exists" });
  }

  const result = await userCollection.insertOne({
    email,
    role,
    loginCount,
  });

  res.send(result);
});

// 🔄 Get all cars owned by the logged-in user
app.get("/my-cars", verifyFirebaseToken, async (req, res) => {
  try {
    const cars = await carsCollection
      .find({ ownerEmail: req.firebaseUser.email })
      .sort({ createdAt: -1 })
      .toArray();

    res.send(cars);
  } catch (error) {
    console.error("Error fetching my cars:", error);
    res.status(500).send({ message: "Failed to fetch cars" });
  }
});

// ✏️ Update car by ID (only for the owner)
app.put("/update-car/:id", verifyFirebaseToken, async (req, res) => {
  try {
    const id = req.params.id;
    const updatedCar = req.body;

    const car = await carsCollection.findOne({ _id: new ObjectId(id) });

    if (!car) {
      return res.status(404).json({ message: "Car not found" });
    }

    if (car.ownerEmail !== req.firebaseUser.email) {
      return res.status(403).json({ message: "Forbidden: Not your car" });
    }

    const result = await carsCollection.updateOne(
      { _id: new ObjectId(id) },
      { $set: updatedCar }
    );

    res.send({ message: "Car updated", result });
  } catch (error) {
    console.error("Update error:", error);
    res.status(500).send({ message: "Failed to update car." });
  }
});



// 🗑️ Delete car by ID (only for the owner)
app.delete("/delete-car/:id", verifyFirebaseToken, async (req, res) => {
  try {
    const carId = req.params.id;

    const car = await carsCollection.findOne({ _id: new ObjectId(carId) });

    if (!car) {
      return res.status(404).json({ message: "Car not found" });
    }

    if (car.ownerEmail !== req.firebaseUser.email) {
      return res.status(403).json({ message: "Forbidden: Not your car" });
    }

    const result = await carsCollection.deleteOne({ _id: new ObjectId(carId) });

    res.send({ message: "Car deleted", result });
  } catch (error) {
    console.error("Delete error:", error);
    res.status(500).send({ message: "Delete failed" });
  }
});

// GET bookings by userEmail (protected route)
app.get('/bookings', verifyFirebaseToken, async (req, res) => {
  try {
    const email = req.query.email;
    if (!email) {
      return res.status(400).json({ message: 'Email query parameter is required' });
    }

    const bookings = await bookingsCollection.find({ userEmail: email }).toArray();

    res.status(200).json(bookings);
  } catch (error) {
    console.error('Error fetching bookings:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});
// DELETE a booking
app.delete("/bookings/:id", verifyFirebaseToken, async (req, res) => {
  try {
    const bookingId = req.params.id;

    const booking = await bookingsCollection.findOne({ _id: new ObjectId(bookingId) });

    if (!booking) {
      return res.status(404).json({ message: "Booking not found" });
    }

    // ✅ Delete the booking
    await bookingsCollection.deleteOne({ _id: new ObjectId(bookingId) });

    // ✅ Update the car's status back to available and reduce bookingCount
    await carsCollection.updateOne(
      { _id: new ObjectId(booking.carId) },
      {
        $set: {
      status: "available",
      availability: "available",
    },
        $inc: { bookingCount: -1 }
      }
    );

    res.send({ message: "Booking cancelled and car status updated." });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: "Something went wrong" });
  }
});


// PATCH a booking (for date update)
app.patch("/bookings/:id", async (req, res) => {
  const { id } = req.params;
  const { date } = req.body;
  try {
    const result = await bookingsCollection.updateOne(
      { _id: new ObjectId(id) },
      { $set: { date } }
    );
    res.send(result);
  } catch (error) {
    console.error("Update failed", error);
    res.status(500).send({ message: "Update failed", error });
  }
});





app.get("/cars/:id", async (req, res) => {
  const id = req.params.id;
  const car = await carsCollection.findOne({ _id: new ObjectId(id) });
  res.send(car);
});

app.patch("/cars/:id", verifyFirebaseToken, async (req, res) => {
  const id = req.params.id;
  const updatedCar = req.body;

  const result = await carsCollection.updateOne(
    { _id: new ObjectId(id) },
    { $set: updatedCar }
  );
  res.send(result);
});

    
    app.get("/details/:id", async (req, res) => {
      try {
        const carId = req.params.id;
        const car = await carsCollection.findOne({ _id: new ObjectId(carId) });

        if (!car) {
          return res.status(404).send({ message: "car not found" });
        }

        res.send(car);
      } catch (err) {
        console.error("Details error:", err);
        res.status(500).send({ message: "Server error" });
      }
    });


    app.get("/my-booking-check", async (req, res) => {
  const { email, carId } = req.query;
  const exists = await bookingsCollection.findOne({ requesterEmail: email, carId });
  res.send({ exists: !!exists });
});


    console.log("✅ MongoDB connected");
  } catch (err) {
    console.error("❌ Error connecting to MongoDB:", err);
  }
}

run().catch(console.dir);

app.listen(PORT, () => {
  console.log(`🚀 Server is running on http://localhost:${PORT}`);
});

