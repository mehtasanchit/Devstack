import mongoose from "mongoose";

const Schema = mongoose.Schema;

const userschema = new Schema({
    email:{type:String , unique:true},
    password:String,
    name:String
});

export const User=mongoose.model("User",userschema);

