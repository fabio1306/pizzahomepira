# Use a Node.js lightweight base image
FROM node:18-alpine

# Set working directory inside the container
WORKDIR /app

# Copy dependency definition files
COPY package*.json ./

# Install production dependencies
RUN npm install --omit=dev

# Copy the rest of the application source files
COPY . .

# Expose the application port
EXPOSE 3009

# Define environment defaults
ENV PORT=3009
ENV NODE_ENV=production

# Start the server
CMD ["node", "server.js"]
