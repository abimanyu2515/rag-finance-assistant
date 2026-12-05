import { supabase } from "../config/supabase.js";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

// Compared against when the email doesn't exist, so that path costs the same
// bcrypt work as a wrong password. Same cost factor (10) as real hashes.
const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-timing", 10);

export const register = async (req, res) => {
  try {
    const { name, email, password } = req.body;

    const { data: existingUser, error: findError } = await supabase
      .from('users')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (existingUser) {
      return res.status(409).json({ message: "User exists" })
    }

    const hashed = await bcrypt.hash(password, 10);

    const { data: user, error: insertError } = await supabase
      .from('users')
      .insert([{
        name,
        email,
        password: hashed
      }])
      .select('id, name, email')
      .single();

    if (insertError) throw insertError;

    res.status(201).json({ 
      message: "User created successfully",
      user: {
        id: user.id,
        name: user.name,
        email: user.email
      }
    })
  } catch (error) {
    console.error("Error creating user:", error);
    res.status(500).json({ message: "Internal server error" });
  }
};

export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    const { data: user, error } = await supabase
      .from('users')
      .select('id, name, email, password')
      .eq('email', email)
      .maybeSingle();

    if (error) throw error;

    // Same message, status and timing whether the email exists or not, so the
    // response can't be used to find out which emails have accounts. For an
    // unknown email we still run bcrypt against a dummy hash.
    const isMatch = await bcrypt.compare(String(password ?? ""), user?.password ?? DUMMY_HASH);

    if (!user || !isMatch) return res.status(400).json({ message: "Invalid email or password" });

    const token = jwt.sign(
      { id: user.id },
      process.env.JWT_SECRET,
      { expiresIn: "7d" }
    );

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email
      }
    })
  } catch (error) {
      console.error("Error logging in:", error);
      res.status(500).json({ message: "Internal server error" });
  }
};
