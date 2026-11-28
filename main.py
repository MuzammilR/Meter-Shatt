import joblib
import os
import pandas as pd
from pathlib import Path
from fastapi import FastAPI
from pydantic import BaseModel , Field
from typing import Literal
from fastapi.middleware.cors import CORSMiddleware

model = joblib.load(Path(__file__).resolve().with_name("model.pkl"))
app = FastAPI()

# Allow all origins or specify exact frontend origin
origins = [
    "http://127.0.0.1:5500",
    "http://localhost:5500",
    "*"  # Sub origins allow karne ke liye
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Production ke ilawa dev environment ke liye "*" test karein
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# A first pydantic model to define the input data structure
class StudentData(BaseModel):
    age                     : int = Field(..., gt=10, le=100)
    gender                  : Literal['Male', 'Female'] 
    country                 : str
    academic_level          : Literal['Undergraduate', 'Graduate', 'High School']
    most_used_platform      : Literal['Facebook', 'LinkedIn', 'Instagram', 'Snapchat', 'Twitter','YouTube', 'TikTok', 'LINE', 'KakaoTalk', 'VKontakte', 'WhatsApp','WeChat']
    purpose_of_use          : Literal['Networking', 'Education', 'Entertainment', 'News']
    avg_daily_usage_hours   : float = Field(...,ge=0, le=24)
    daily_unlocks           : int   = Field(...,ge=0)
    study_hours             : float = Field(...,ge=0 , le=24)
    physical_activity_hours : float = Field(...,ge=0 , le=24,)
    sleep_hours_per_night   : float = Field(...,ge=0, le=24)
    stress_level            : Literal['Medium', 'Low', 'Very High', 'High']
   




# Describe What we send back

class PredictionResponse(BaseModel):
    predicted_Mental_Health_Score : float


@app.get("/")
def greet():
    return {"message": "Hello! Welcome to the Mental Health Prediction API. Please provide the necessary input data to receive predictions from our model."}


top_countries = {
    'India', 'USA', 'Canada', 'Australia', 'UK', 'Germany',
    'Mexico', 'Turkey', 'France'
}

@app.post("/predict", response_model = PredictionResponse)
def predict(data : StudentData):

    country = data.country.strip()
    country_group = country if country in top_countries else 'Other'
    input_row = pd.DataFrame([{
        'Study_Hours'            : data.study_hours,
        'Age'                    : data.age,
        'Avg_Daily_Usage_Hours'  : data.avg_daily_usage_hours,
        'Daily_Unlocks'          : data.daily_unlocks,
        'Physical_Activity_Hours': data.physical_activity_hours,
        'Sleep_Hours_Per_Night'  : data.sleep_hours_per_night,
        'Stress_Level'           : data.stress_level,
        'Gender'                 : data.gender,
        'Academic_Level'         : data.academic_level,
        'Most_Used_Platform'     : data.most_used_platform,
        'Purpose_Of_Use'         : data.purpose_of_use,
        'Grouped_country'        : country_group
    }])


    prediction = model.predict(input_row)[0]
    return PredictionResponse(predicted_Mental_Health_Score = round(float(prediction)))